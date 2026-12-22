export const ONBOARDING_ROLES = ['player', 'master', 'both'] as const;
export type OnboardingRole = (typeof ONBOARDING_ROLES)[number];

/**
 * What the account has already seen or put aside: a screen's first-visit hint
 * (`table`, `world`), a task it chose to leave for later (`prep`, `roll`) and
 * the first-steps card.
 */
export const ONBOARDING_HINTS = ['table', 'prep', 'world', 'roll', 'first-steps'] as const;
export type OnboardingHint = (typeof ONBOARDING_HINTS)[number];

export type OnboardingState = {
  role: OnboardingRole | null;
  tourCompletedAt: string | null;
  hintsSeen: OnboardingHint[];
  inviteSharedAt: string | null;
  trainingCompletedAt: string | null;
};

export const INITIAL_ONBOARDING: OnboardingState = {
  role: null,
  tourCompletedAt: null,
  hintsSeen: [],
  inviteSharedAt: null,
  trainingCompletedAt: null,
};

/** Rows written before a field existed read as if it was never set. */
export function normalizeOnboarding(value: unknown): OnboardingState {
  const raw = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  return {
    role: isOnboardingRole(raw.role) ? raw.role : null,
    tourCompletedAt: typeof raw.tourCompletedAt === 'string' ? raw.tourCompletedAt : null,
    hintsSeen: Array.isArray(raw.hintsSeen) ? raw.hintsSeen.filter(isOnboardingHint) : [],
    inviteSharedAt: typeof raw.inviteSharedAt === 'string' ? raw.inviteSharedAt : null,
    trainingCompletedAt: typeof raw.trainingCompletedAt === 'string' ? raw.trainingCompletedAt : null,
  };
}

export type OnboardingPatch = {
  role?: OnboardingRole;
  tourCompleted?: true;
  hintSeen?: OnboardingHint;
  inviteShared?: true;
  restartTour?: true;
};

export function isOnboardingRole(value: unknown): value is OnboardingRole {
  return typeof value === 'string' && (ONBOARDING_ROLES as readonly string[]).includes(value);
}

export function isOnboardingHint(value: unknown): value is OnboardingHint {
  return typeof value === 'string' && (ONBOARDING_HINTS as readonly string[]).includes(value);
}

const PATCH_KEYS = ['role', 'tourCompleted', 'hintSeen', 'inviteShared', 'restartTour'];

/** Undefined when the body is not a patch: an unknown key, a bad value, or nothing to change. */
export function parseOnboardingPatch(value: unknown): OnboardingPatch | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const body = value as Record<string, unknown>;
  const keys = Object.keys(body);
  if (keys.length === 0 || keys.some((key) => !PATCH_KEYS.includes(key))) return undefined;
  if (body.role !== undefined && !isOnboardingRole(body.role)) return undefined;
  if (body.hintSeen !== undefined && !isOnboardingHint(body.hintSeen)) return undefined;
  for (const flag of ['tourCompleted', 'inviteShared', 'restartTour']) {
    if (body[flag] !== undefined && body[flag] !== true) return undefined;
  }
  return {
    ...(body.role !== undefined ? { role: body.role as OnboardingRole } : {}),
    ...(body.tourCompleted ? { tourCompleted: true as const } : {}),
    ...(body.hintSeen !== undefined ? { hintSeen: body.hintSeen as OnboardingHint } : {}),
    ...(body.inviteShared ? { inviteShared: true as const } : {}),
    ...(body.restartTour ? { restartTour: true as const } : {}),
  };
}

/**
 * Restarting the welcome brings the screen hints back too: whoever asks to
 * see it again wants the whole walk, not half of it. What the account did
 * (sharing the invite) stays done.
 */
export function applyOnboardingPatch(state: OnboardingState, patch: OnboardingPatch, now: Date): OnboardingState {
  let next: OnboardingState = { ...state, hintsSeen: [...state.hintsSeen] };
  if (patch.restartTour) next = { ...next, tourCompletedAt: null, hintsSeen: [] };
  if (patch.role) next.role = patch.role;
  if (patch.tourCompleted && !next.tourCompletedAt) next.tourCompletedAt = now.toISOString();
  if (patch.hintSeen && !next.hintsSeen.includes(patch.hintSeen)) next.hintsSeen.push(patch.hintSeen);
  if (patch.inviteShared && !next.inviteSharedAt) next.inviteSharedAt = now.toISOString();
  return next;
}

/** What the server found in the database about the user, and nothing else. */
export type OnboardingFacts = {
  playerCampaignId: string | null;
  masterCampaignId: string | null;
  masterCampaignHasPlayers: boolean;
  inviteShared: boolean;
  hasCharacter: boolean;
  hasRolled: boolean;
  hasScene: boolean;
  trainingCompleted: boolean;
};

export const FIRST_STEP_IDS = ['sign-in', 'join', 'character', 'roll', 'create-campaign', 'invite', 'scene', 'train'] as const;
export type FirstStepId = (typeof FIRST_STEP_IDS)[number];
export type FirstStep = { id: FirstStepId; done: boolean; optional?: true };

/**
 * Every step is something the account does by itself, now. Sending the
 * invite counts when the link is shared, not when a friend joins, and opening
 * a scene waits for the session day, so it is a task in the Preparo and not a
 * step: the trail never sits unfinished waiting on someone or something else.
 */
const PATHS: Record<OnboardingRole, FirstStepId[]> = {
  player: ['sign-in', 'join', 'character', 'roll'],
  master: ['sign-in', 'create-campaign', 'invite', 'scene'],
  both: ['sign-in', 'create-campaign', 'invite', 'character', 'roll'],
};

/** Without a chosen role, someone who already runs a table follows the master's path. */
export function effectiveOnboardingRole(
  role: OnboardingRole | null,
  facts: Pick<OnboardingFacts, 'masterCampaignId'>,
): OnboardingRole {
  return role ?? (facts.masterCampaignId ? 'master' : 'player');
}

export function firstSteps(role: OnboardingRole | null, facts: OnboardingFacts): FirstStep[] {
  const path = PATHS[effectiveOnboardingRole(role, facts)];
  const done: Record<FirstStepId, boolean> = {
    'sign-in': true,
    join: facts.playerCampaignId !== null,
    character: facts.hasCharacter,
    roll: facts.hasRolled,
    'create-campaign': facts.masterCampaignId !== null,
    invite: facts.inviteShared || facts.masterCampaignHasPlayers,
    scene: facts.hasScene,
    train: facts.trainingCompleted,
  };
  return [
    ...path.map((id) => ({ id, done: done[id] })),
    { id: 'train' as const, done: done.train, optional: true as const },
  ];
}

/**
 * The welcome opens by itself only for an account that has not seen it and
 * has no table yet. Someone who arrives by an invite is already at the table,
 * and the trail and the screen's own tasks take over from there.
 */
export function tourDue(state: OnboardingState, facts: Pick<OnboardingFacts, 'playerCampaignId' | 'masterCampaignId'>): boolean {
  return state.tourCompletedAt === null && facts.playerCampaignId === null && facts.masterCampaignId === null;
}
