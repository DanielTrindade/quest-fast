import { randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { Hono, type Context as HonoContext } from 'hono';
import { campaignBans, campaignMembers, campaigns, users, type Db } from '@quest-fast/db';
import { normalizeInviteCode, parseNextSessionAt, type CampaignArchiveResponse, type NextSessionResponse } from '@quest-fast/shared';
import type { Context } from '../context.ts';
import { banRoutes, isBanned } from './bans.ts';
import { releaseControl } from '../combat/routes.ts';
import { forgetWorldViewer } from '../world/routes.ts';
import { withUniqueCode } from './unique-code.ts';
import { originKey, tooManyAttempts, type AttemptLimiter } from '../invites/attempt-limiter.ts';
import { allowArchivedWrites, requireAuth, requireCampaignRole } from '../middleware.ts';
import { recordCampaignArchiveEvent } from '../events/feed.ts';
import { closeWrites, openWrites } from './archive-gate.ts';

const NAME_LIMIT = 80;
const DESCRIPTION_LIMIT = 500;

/**
 * The campaign and its master membership are one write: a failure while adding
 * the member must not leave a masterless campaign behind.
 */
function createCampaignWithCode(db: Db, name: string, description: string, creatorId: string) {
  return withUniqueCode((code) =>
    db.transaction((tx) => {
      const campaign = tx
        .insert(campaigns)
        .values({ id: randomUUID(), name, description, inviteCode: code })
        .returning()
        .get();
      tx.insert(campaignMembers)
        .values({ id: randomUUID(), campaignId: campaign.id, userId: creatorId, role: 'master' })
        .run();
      return campaign;
    }),
  );
}

function validText(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.trim();
  return clean.length > 0 && clean.length <= limit ? clean : undefined;
}

// Error messages are player-facing, so they stay in Portuguese.
export function campaignRoutes(attempts: AttemptLimiter) {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth);

  routes.post('/', async (c) => {
    const { db } = c.var.deps;
    const body = (await c.req.json().catch(() => null)) as { name?: unknown; description?: unknown } | null;
    const name = validText(body?.name, NAME_LIMIT);
    if (!name) return c.json({ error: `Informe um nome de até ${NAME_LIMIT} caracteres.` }, 422);

    const rawDescription = typeof body?.description === 'string' ? body.description.trim() : '';
    if (rawDescription.length > DESCRIPTION_LIMIT) {
      return c.json({ error: `A descrição deve ter até ${DESCRIPTION_LIMIT} caracteres.` }, 422);
    }

    const campaign = createCampaignWithCode(db, name, rawDescription, c.var.user.id);
    return c.json(
      {
        id: campaign.id,
        name: campaign.name,
        description: campaign.description,
        role: 'master',
        inviteCode: campaign.inviteCode,
        archivedAt: null,
        nextSessionAt: null,
      },
      201,
    );
  });

  routes.get('/', (c) => {
    const { db } = c.var.deps;
    const rows = db
      .select({
        id: campaigns.id,
        name: campaigns.name,
        description: campaigns.description,
        role: campaignMembers.role,
        joinedAt: campaignMembers.joinedAt,
        archivedAt: campaigns.archivedAt,
      })
      .from(campaignMembers)
      .innerJoin(campaigns, eq(campaigns.id, campaignMembers.campaignId))
      .where(eq(campaignMembers.userId, c.var.user.id))
      .orderBy(desc(campaignMembers.joinedAt))
      .all();
    return c.json({ campaigns: rows.map((row) => ({ ...row, archivedAt: row.archivedAt?.toISOString() ?? null })) });
  });

  routes.post('/join', async (c) => {
    const { db } = c.var.deps;
    const body = (await c.req.json().catch(() => null)) as { code?: unknown } | null;
    const code = typeof body?.code === 'string' ? normalizeInviteCode(body.code) : undefined;
    if (!code) return c.json({ error: 'Código de convite inválido.' }, 422);

    // The user budget follows the account across addresses; the origin one
    // follows the address across accounts.
    const guesser = [originKey(c), `user:${c.var.user.id}`];
    const wait = attempts.retryAfter(guesser);
    if (wait) return tooManyAttempts(c, wait);

    const campaign = db.select().from(campaigns).where(eq(campaigns.inviteCode, code)).get();
    if (!campaign) {
      attempts.fail(guesser);
      return c.json({ error: 'Código de convite inválido.' }, 404);
    }

    if (isBanned(db, campaign.id, c.var.user.id)) {
      return c.json({ error: 'Você não pode entrar nesta mesa. Fale com quem te chamou.' }, 403);
    }

    const alreadyMember = db
      .select({ role: campaignMembers.role })
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, campaign.id), eq(campaignMembers.userId, c.var.user.id)))
      .get();

    // Rejoining with the same code leads to the campaign, without duplicating.
    if (alreadyMember) return c.json({ id: campaign.id, name: campaign.name, role: alreadyMember.role }, 200);

    // Whoever holds the code already knows the campaign exists: no need for a 404.
    if (campaign.archivedAt) return c.json({ error: 'Esta mesa está arquivada.' }, 409);

    db.insert(campaignMembers)
      .values({ id: randomUUID(), campaignId: campaign.id, userId: c.var.user.id, role: 'player' })
      .run();
    return c.json({ id: campaign.id, name: campaign.name, role: 'player' }, 201);
  });

  routes.get('/:campaignId', requireCampaignRole(), (c) => {
    const { db } = c.var.deps;
    const campaign = db.select().from(campaigns).where(eq(campaigns.id, c.var.campaignId)).get();
    if (!campaign) return c.json({ error: 'Campanha não encontrada.' }, 404);
    return c.json({
      id: campaign.id,
      name: campaign.name,
      description: campaign.description,
      role: c.var.role,
      // The code only exists in the master's response.
      ...(c.var.role === 'master' ? { inviteCode: campaign.inviteCode } : {}),
      archivedAt: campaign.archivedAt?.toISOString() ?? null,
      nextSessionAt: campaign.nextSessionAt?.toISOString() ?? null,
    });
  });

  routes.patch('/:campaignId/next-session', requireCampaignRole('master'), async (c) => {
    const { db, hub } = c.var.deps;
    const body = (await c.req.json().catch(() => null)) as { nextSessionAt?: unknown } | null;
    const parsed = parseNextSessionAt(body?.nextSessionAt);
    if ('error' in parsed) return c.json({ error: parsed.error }, 422);
    const nextSessionAt = parsed.value === null ? null : new Date(parsed.value);
    db.update(campaigns).set({ nextSessionAt }).where(eq(campaigns.id, c.var.campaignId)).run();
    hub.publishCampaignChanged(c.var.campaignId);
    const answer: NextSessionResponse = { nextSessionAt: parsed.value };
    return c.json(answer);
  });

  // Archiving is reversible and idempotent: setting the state it already has
  // answers the same, with no new feed event (#197). Before archiving, the
  // writes under way finish and no new one starts; a drag in progress is let go.
  const setArchived = (archive: boolean) => async (c: HonoContext<Context>) => {
    const { db, hub, locks } = c.var.deps;
    const campaignId = c.var.campaignId;
    if (archive && !(await closeWrites(db, campaignId))) {
      return c.json({ error: 'Há alterações em andamento nesta mesa. Tente de novo em instantes.' }, 409);
    }
    let event: ReturnType<typeof recordCampaignArchiveEvent> | null;
    try {
      event = db.transaction((tx) => {
        const current = tx.select({ archivedAt: campaigns.archivedAt }).from(campaigns).where(eq(campaigns.id, campaignId)).get();
        if (!current || (current.archivedAt !== null) === archive) return null;
        tx.update(campaigns).set({ archivedAt: archive ? new Date() : null }).where(eq(campaigns.id, campaignId)).run();
        return recordCampaignArchiveEvent(tx, {
          campaignId,
          userId: c.var.user.id,
          userName: c.var.user.name,
          payload: { kind: archive ? 'campaign.archived' : 'campaign.unarchived' },
        });
      });
    } finally {
      openWrites(db, campaignId);
    }
    if (archive) locks.abandonCampaign(campaignId);
    if (event) {
      hub.publish(campaignId, event);
      hub.publishCampaignChanged(campaignId);
    }
    const campaign = db.select({ archivedAt: campaigns.archivedAt }).from(campaigns).where(eq(campaigns.id, campaignId)).get()!;
    const answer: CampaignArchiveResponse = { archivedAt: campaign.archivedAt?.toISOString() ?? null };
    return c.json(answer);
  };

  routes.post('/:campaignId/archive', allowArchivedWrites, requireCampaignRole('master'), setArchived(true));
  routes.post('/:campaignId/unarchive', allowArchivedWrites, requireCampaignRole('master'), setArchived(false));

  routes.post('/:campaignId/invite', requireCampaignRole('master'), (c) => {
    const { db } = c.var.deps;
    const inviteCode = withUniqueCode((code) => {
      db.update(campaigns).set({ inviteCode: code }).where(eq(campaigns.id, c.var.campaignId)).run();
      return code;
    });
    return c.json({ inviteCode });
  });

  routes.get('/:campaignId/members', requireCampaignRole(), (c) => {
    const { db } = c.var.deps;
    const members = db
      .select({
        id: campaignMembers.id,
        userId: users.id,
        name: users.name,
        avatarUrl: users.avatarUrl,
        role: campaignMembers.role,
        joinedAt: campaignMembers.joinedAt,
      })
      .from(campaignMembers)
      .innerJoin(users, eq(users.id, campaignMembers.userId))
      .where(eq(campaignMembers.campaignId, c.var.campaignId))
      // Master first, then join order. Without the id tie-break, two members
      // who joined in the same second would come out in undefined order.
      .orderBy(
        sql`case ${campaignMembers.role} when 'master' then 0 else 1 end`,
        campaignMembers.joinedAt,
        campaignMembers.id,
      )
      .all();
    return c.json({ members });
  });

  routes.delete('/:campaignId/members/me', allowArchivedWrites, requireCampaignRole(), (c) => {
    const { db } = c.var.deps;
    // Leaving would strand the campaign without a master; refuse.
    if (c.var.role === 'master') {
      return c.json({ error: 'O mestre não pode sair da própria campanha.' }, 409);
    }
    db.delete(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, c.var.campaignId), eq(campaignMembers.userId, c.var.user.id)))
      .run();
    c.var.deps.hub.kick(c.var.campaignId, c.var.user.id);
    releaseControl(c.var.deps, c.var.campaignId, c.var.user.id);
    forgetWorldViewer(db, c.var.campaignId, c.var.user.id);
    return c.body(null, 204);
  });

  routes.delete('/:campaignId/members/:memberId', allowArchivedWrites, requireCampaignRole('master'), (c) => {
    const { db } = c.var.deps;
    const memberId = c.req.param('memberId');
    const target = db
      .select()
      .from(campaignMembers)
      .where(and(eq(campaignMembers.id, memberId), eq(campaignMembers.campaignId, c.var.campaignId)))
      .get();

    if (!target) return c.json({ error: 'Membro não encontrado.' }, 404);
    if (target.role === 'master') return c.json({ error: 'O mestre não pode ser removido.' }, 409);

    db.transaction((tx) => {
      tx.delete(campaignMembers).where(eq(campaignMembers.id, target.id)).run();
      tx.insert(campaignBans)
        .values({ id: randomUUID(), campaignId: c.var.campaignId, userId: target.userId })
        .onConflictDoNothing()
        .run();
    });
    // The membership is gone; an open socket must not keep the room.
    c.var.deps.hub.kick(c.var.campaignId, target.userId);
    releaseControl(c.var.deps, c.var.campaignId, target.userId);
    forgetWorldViewer(db, c.var.campaignId, target.userId);
    return c.body(null, 204);
  });

  routes.route('/', banRoutes());

  return routes;
}
