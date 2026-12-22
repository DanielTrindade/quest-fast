import { createMiddleware } from 'hono/factory';
import { and, eq } from 'drizzle-orm';
import { campaignMembers, campaigns } from '@quest-fast/db';
import type { Role } from '@quest-fast/shared';
import { getCookie } from 'hono/cookie';
import type { Context } from './context.ts';
import { SESSION_COOKIE, sessionUser } from './auth/session.ts';
import { startWrite } from './campaigns/archive-gate.ts';
import { TRAINING_ACTIVITY_TOUCH_MS, touchTrainingCampaign } from './training/service.ts';

/** No data route answers without a valid session. */
export const requireAuth = createMiddleware<Context>(async (c, next) => {
  const { db } = c.var.deps;
  const sessionId = getCookie(c, SESSION_COOKIE);
  const user = sessionId ? sessionUser(db, sessionId) : undefined;
  // Message is player-facing, so it stays in Portuguese.
  if (!user) return c.json({ error: 'Não autenticado.' }, 401);
  c.set('user', user);
  await next();
});

/** Public routes that tweak their answer for a logged-in viewer; never 401. */
export const optionalAuth = createMiddleware<Context>(async (c, next) => {
  const { db } = c.var.deps;
  const sessionId = getCookie(c, SESSION_COOKIE);
  const viewer = sessionId ? sessionUser(db, sessionId) : undefined;
  if (viewer) c.set('viewer', viewer);
  await next();
});

/** Methods that never write: they still answer in an archived campaign. */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Lets the route write while the campaign is archived. Only archiving and
 * unarchiving (both idempotent), a player leaving and the master removing a
 * member use it (#197); must come before `requireCampaignRole`.
 */
export const allowArchivedWrites = createMiddleware<Context>(async (c, next) => {
  c.set('archivedWrites', true);
  await next();
});

/**
 * Resolves the role from `CampaignMember`. A non-member gets 404, not 403:
 * confirming the campaign exists is already a leak to a non-member.
 *
 * An archived campaign is read-only for everyone, in this one place: any
 * method that writes answers 409, unless the route opted in with
 * `allowArchivedWrites`. The role is checked first, so a player still gets
 * 403 for a master's route. A write that passes is counted until it answers,
 * so archiving waits for it instead of letting it land afterwards.
 */
export function requireCampaignRole(...allowedRoles: Role[]) {
  return createMiddleware<Context>(async (c, next) => {
    const { db } = c.var.deps;
    const user = c.var.user;
    const campaignId = c.req.param('campaignId');
    if (!campaignId) return c.json({ error: 'Campanha não informada.' }, 400);

    const member = db
      .select({
        role: campaignMembers.role,
        archivedAt: campaigns.archivedAt,
        trainingUserId: campaigns.trainingUserId,
        lastActivityAt: campaigns.lastActivityAt,
      })
      .from(campaignMembers)
      .innerJoin(campaigns, eq(campaigns.id, campaignMembers.campaignId))
      .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, user.id)))
      .get();

    if (!member) return c.json({ error: 'Campanha não encontrada.' }, 404);
    if (allowedRoles.length > 0 && !allowedRoles.includes(member.role)) {
      return c.json({ error: 'Ação permitida apenas ao mestre.' }, 403);
    }
    if (member.trainingUserId === user.id && (!member.lastActivityAt || Date.now() - member.lastActivityAt.getTime() > TRAINING_ACTIVITY_TOUCH_MS)) {
      touchTrainingCampaign(db, campaignId);
    }
    const archived = member.archivedAt !== null;
    const gated = !READ_METHODS.has(c.req.method) && !c.var.archivedWrites;
    const endWrite = gated && !archived ? startWrite(db, campaignId) : undefined;
    if (gated && !endWrite) return c.json({ error: 'Esta mesa está arquivada.' }, 409);

    c.set('role', member.role);
    c.set('training', member.trainingUserId !== null);
    c.set('archived', archived);
    c.set('campaignId', campaignId);
    try {
      await next();
    } finally {
      endWrite?.();
    }
  });
}
