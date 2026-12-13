import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  campaignMembers,
  campaigns,
  characters,
  scenes,
  sessionEvents,
  users,
  type Db,
} from '@quest-fast/db';
import {
  applyOnboardingPatch,
  firstSteps,
  normalizeOnboarding,
  parseOnboardingPatch,
  type OnboardingFacts,
  type OnboardingResponse,
  type OnboardingState,
} from '@quest-fast/shared';
import type { Context } from '../context.ts';
import { requireAuth } from '../middleware.ts';

/** An archived campaign is read-only (#197): the first steps lead only to tables that still play. */
function campaignsAs(db: Db, userId: string, role: 'master' | 'player') {
  return db
    .select({ id: campaignMembers.campaignId })
    .from(campaignMembers)
    .innerJoin(campaigns, eq(campaigns.id, campaignMembers.campaignId))
    .where(and(eq(campaignMembers.userId, userId), eq(campaignMembers.role, role), isNull(campaigns.archivedAt)))
    .orderBy(asc(campaignMembers.joinedAt), asc(campaignMembers.campaignId))
    .all()
    .map((row) => row.id);
}

/** Only the user's own rows count; another member's progress never shows here. */
export function onboardingFacts(db: Db, userId: string, state: OnboardingState): OnboardingFacts {
  const mastered = campaignsAs(db, userId, 'master');
  const played = campaignsAs(db, userId, 'player');
  const inMastered = mastered.length > 0;
  const exists = (rows: unknown[]) => rows.length > 0;

  return {
    playerCampaignId: played[0] ?? null,
    masterCampaignId: mastered[0] ?? null,
    masterCampaignHasPlayers: inMastered && exists(db
      .select({ id: campaignMembers.id })
      .from(campaignMembers)
      .where(and(inArray(campaignMembers.campaignId, mastered), ne(campaignMembers.userId, userId)))
      .limit(1)
      .all()),
    inviteShared: state.inviteSharedAt !== null,
    hasCharacter: exists(db.select({ id: characters.id }).from(characters).where(eq(characters.ownerId, userId)).limit(1).all()),
    hasRolled: exists(db
      .select({ id: sessionEvents.id })
      .from(sessionEvents)
      .where(and(eq(sessionEvents.userId, userId), eq(sessionEvents.type, 'roll')))
      .limit(1)
      .all()),
    hasScene: inMastered && exists(db
      .select({ id: scenes.id })
      .from(scenes)
      .where(inArray(scenes.campaignId, mastered))
      .limit(1)
      .all()),
  };
}

function response(db: Db, userId: string, onboarding: OnboardingState): OnboardingResponse {
  const facts = onboardingFacts(db, userId, onboarding);
  return {
    onboarding,
    steps: firstSteps(onboarding.role, facts),
    playerCampaignId: facts.playerCampaignId,
    masterCampaignId: facts.masterCampaignId,
  };
}

/** The account's own walk through the product; there is no one else's to read. */
export function onboardingRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth);

  routes.get('/', (c) => {
    const { db } = c.var.deps;
    return c.json(response(db, c.var.user.id, normalizeOnboarding(c.var.user.onboarding)));
  });

  routes.patch('/', async (c) => {
    const { db } = c.var.deps;
    const patch = parseOnboardingPatch(await c.req.json().catch(() => undefined));
    if (!patch) return c.json({ error: 'Pedido inválido para o onboarding.' }, 422);
    const next = applyOnboardingPatch(normalizeOnboarding(c.var.user.onboarding), patch, new Date());
    db.update(users).set({ onboarding: next }).where(eq(users.id, c.var.user.id)).run();
    return c.json(response(db, c.var.user.id, next));
  });

  return routes;
}
