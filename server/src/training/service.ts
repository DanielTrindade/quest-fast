import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import {
  assets,
  campaignMembers,
  campaigns,
  characters,
  combatants,
  encounters,
  scenes,
  sessionEvents,
  tokens,
  users,
  type CampaignRow,
  type Db,
  type UserRow,
} from '@quest-fast/db';
import {
  NO_TRAINING_FACTS,
  abilityModifier,
  defaultGrid,
  effectiveOnboardingRole,
  generateInviteCode,
  normalizeOnboarding,
  trainingComplete,
  trainingSteps,
  type Attack,
  type OnboardingRole,
  type RollPayload,
  type TrainingFacts,
  type TrainingStatus,
} from '@quest-fast/shared';
import type { Deps } from '../context.ts';
import { closeWrites, openWrites } from '../campaigns/archive-gate.ts';
import type { Executor } from '../combat/state.ts';

export const TRAINING_CAMPAIGN_NAME = 'Mesa de treino';
export const TRAINING_DESCRIPTION = 'Um combate curto para experimentar a mesa sem tocar nas campanhas de verdade.';
export const TRAINING_MAP_PATH = 'training/table-map.jpg';
export const TRAINING_MAP_WIDTH = 1500;
export const TRAINING_MAP_HEIGHT = 1000;
export const TRAINING_MAP_SIZE = 43408;
export const TRAINING_INACTIVITY_MS = 7 * 24 * 60 * 60 * 1000;
export const TRAINING_SWEEP_LIMIT = 5;
export const TRAINING_ACTIVITY_TOUCH_MS = 60 * 60 * 1000;

const CELL = TRAINING_MAP_WIDTH / 30;
const CHARACTER_POSITION = { x: 4.5 * CELL, y: 4.5 * CELL };
const MONSTER_POSITION = { x: 8.5 * CELL, y: 4.5 * CELL };

const TRAINING_ATTACK: Attack = {
  kind: 'attack',
  name: 'Espada longa',
  bonus: 6,
  damage: '1d8+3',
  damageType: 'Cortante',
  notes: 'Ataque corpo a corpo.',
  range: '1,5 m',
  cost: 'action',
};

const MONSTER_ATTACK: Attack = {
  kind: 'attack',
  name: 'Clava',
  bonus: 3,
  damage: '1d6+1',
  damageType: 'Contundente',
  notes: '',
  range: '1,5 m',
  cost: 'action',
};

const CHARACTER_SCORES = { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 12, charisma: 8 };

export type TrainingDeps = Pick<Deps, 'db' | 'hub' | 'locks'>;

function uniqueMessage(error: unknown): string {
  const messages: string[] = [];
  for (let current = error; current instanceof Error; current = current.cause) messages.push(current.message);
  return messages.join(' | ');
}

function isUniqueViolation(error: unknown): boolean {
  return uniqueMessage(error).includes('UNIQUE');
}

function isInviteCodeCollision(error: unknown): boolean {
  return uniqueMessage(error).includes('campaigns.invite_code');
}

export function findTrainingCampaign(db: Pick<Db, 'select'>, userId: string): CampaignRow | undefined {
  return db.select().from(campaigns).where(eq(campaigns.trainingUserId, userId)).get();
}

function hasRealMasterCampaign(db: Executor, userId: string): boolean {
  return db
    .select({ id: campaignMembers.id })
    .from(campaignMembers)
    .innerJoin(campaigns, eq(campaigns.id, campaignMembers.campaignId))
    .where(and(
      eq(campaignMembers.userId, userId),
      eq(campaignMembers.role, 'master'),
      isNull(campaigns.trainingUserId),
    ))
    .limit(1)
    .get() !== undefined;
}

export function trainingRole(db: Executor, userId: string, role: OnboardingRole | null): OnboardingRole {
  if (role !== null) return role;
  return effectiveOnboardingRole(role, { masterCampaignId: hasRealMasterCampaign(db, userId) ? 'real' : null });
}

export function trainingFacts(db: Executor, campaignId: string, userId: string): TrainingFacts {
  const character = db
    .select({ id: characters.id })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), eq(characters.ownerId, userId)))
    .limit(1)
    .get();
  const monster = db
    .select({ id: combatants.id })
    .from(combatants)
    .innerJoin(encounters, eq(encounters.id, combatants.encounterId))
    .where(and(eq(encounters.campaignId, campaignId), ne(combatants.source, 'character')))
    .limit(1)
    .get();

  const events = db
    .select({ type: sessionEvents.type, payload: sessionEvents.payload })
    .from(sessionEvents)
    .where(and(
      eq(sessionEvents.campaignId, campaignId),
      eq(sessionEvents.userId, userId),
      inArray(sessionEvents.type, ['roll', 'combat.damage', 'combat.defeated']),
    ))
    .all();

  let roll = false;
  let attack = false;
  let damage = false;
  for (const event of events) {
    if (event.type === 'roll') {
      const payload = event.payload as RollPayload;
      if (character && payload.characterId === character.id) roll = true;
      if (
        character &&
        monster &&
        payload.rollKind === 'attack' &&
        payload.attackerSource === 'character' &&
        payload.characterId === character.id &&
        payload.target?.combatantId === monster.id &&
        payload.target.hit === true &&
        payload.damage !== undefined &&
        payload.damage.total > 0
      ) {
        attack = true;
      }
    }
    if (event.type === 'combat.damage' || event.type === 'combat.defeated') {
      const payload = event.payload as { combatantId?: string; amount?: number };
      if (monster && payload.combatantId === monster.id && (payload.amount ?? 0) > 0) damage = true;
    }
  }

  let move = false;
  if (character) {
    const tokenRows = db
      .select({ x: tokens.x, y: tokens.y })
      .from(tokens)
      .innerJoin(scenes, eq(scenes.id, tokens.sceneId))
      .where(and(eq(scenes.campaignId, campaignId), eq(tokens.characterId, character.id)))
      .all();
    move = tokenRows.some((token) =>
      Math.abs(token.x - CHARACTER_POSITION.x) > 0.001 || Math.abs(token.y - CHARACTER_POSITION.y) > 0.001,
    );
  }

  let turn = false;
  const encounter = db
    .select()
    .from(encounters)
    .where(eq(encounters.campaignId, campaignId))
    .orderBy(asc(encounters.createdAt), asc(sql`${encounters}.rowid`))
    .limit(1)
    .get();
  if (encounter) {
    const characterCombatant = character
      ? db
          .select({ id: combatants.id })
          .from(combatants)
          .where(and(eq(combatants.encounterId, encounter.id), eq(combatants.characterId, character.id)))
          .limit(1)
          .get()
      : undefined;
    turn = encounter.round > 1 || (
      characterCombatant !== undefined &&
      encounter.activeCombatantId !== null &&
      encounter.activeCombatantId !== characterCombatant.id
    );
  }

  return { roll, attack, move, damage, turn };
}

export function trainingStatus(
  db: Executor,
  user: Pick<UserRow, 'id' | 'onboarding'>,
  campaign: CampaignRow | undefined,
): TrainingStatus {
  const role = trainingRole(db, user.id, normalizeOnboarding(user.onboarding).role);
  if (!campaign) return { campaignId: null, completed: false, steps: trainingSteps(role, NO_TRAINING_FACTS) };
  const facts = trainingFacts(db, campaign.id, user.id);
  return { campaignId: campaign.id, completed: trainingComplete(role, facts), steps: trainingSteps(role, facts) };
}

export function maybeCompleteTraining(tx: Executor, campaignId: string, userId: string, now = new Date()): boolean {
  const campaign = tx
    .select({ trainingUserId: campaigns.trainingUserId })
    .from(campaigns)
    .where(eq(campaigns.id, campaignId))
    .get();
  if (!campaign?.trainingUserId || campaign.trainingUserId !== userId) return false;
  const user = tx.select({ onboarding: users.onboarding }).from(users).where(eq(users.id, userId)).get();
  if (!user) return false;
  const state = normalizeOnboarding(user.onboarding);
  const role = trainingRole(tx, userId, state.role);
  if (!trainingComplete(role, trainingFacts(tx, campaignId, userId))) return false;
  if (state.trainingCompletedAt === null) {
    tx.update(users)
      .set({ onboarding: { ...state, trainingCompletedAt: now.toISOString() } })
      .where(eq(users.id, userId))
      .run();
  }
  return true;
}

export function touchTrainingCampaign(db: Pick<Db, 'update'>, campaignId: string, now = new Date()): void {
  db.update(campaigns).set({ lastActivityAt: now }).where(eq(campaigns.id, campaignId)).run();
}

function seedTraining(db: Executor, userId: string, inviteCode: string, now: Date): string {
  const campaignId = randomUUID();
  const assetId = randomUUID();
  const sceneId = randomUUID();
  const characterId = randomUUID();
  const encounterId = randomUUID();
  const characterCombatantId = randomUUID();
  const monsterCombatantId = randomUUID();
  const grid = defaultGrid(TRAINING_MAP_WIDTH);

  db.insert(campaigns)
    .values({
      id: campaignId,
      name: TRAINING_CAMPAIGN_NAME,
      description: TRAINING_DESCRIPTION,
      inviteCode,
      activeSceneId: sceneId,
      trainingUserId: userId,
      lastActivityAt: now,
    })
    .run();
  db.insert(campaignMembers)
    .values({ id: randomUUID(), campaignId, userId, role: 'master' })
    .run();
  db.insert(assets)
    .values({
      id: assetId,
      campaignId,
      uploadedById: userId,
      path: TRAINING_MAP_PATH,
      mimeType: 'image/jpeg',
      size: TRAINING_MAP_SIZE,
    })
    .run();
  db.insert(scenes)
    .values({
      id: sceneId,
      campaignId,
      name: 'Clareira de treino',
      mapAssetId: assetId,
      mapWidth: TRAINING_MAP_WIDTH,
      mapHeight: TRAINING_MAP_HEIGHT,
      gridEnabled: grid.enabled,
      gridCellSize: grid.cellSize,
      gridOffsetX: grid.offsetX,
      gridOffsetY: grid.offsetY,
      snapToGrid: grid.snap,
      gridOpacity: grid.opacity,
      fogEnabled: false,
      fogRevealed: [],
    })
    .run();
  db.insert(characters)
    .values({
      id: characterId,
      campaignId,
      ownerId: userId,
      name: 'Aventureira',
      race: 'Humana',
      class: 'Guerreira',
      level: 1,
      abilityScores: CHARACTER_SCORES,
      hp: 12,
      hpCurrent: 12,
      ac: 15,
      skills: ['athletics', 'perception'],
      saves: ['strength', 'constitution'],
      attacks: [TRAINING_ATTACK],
      features: ['Segundo fôlego'],
      description: 'Ficha de treino: pronta para um combate curto.',
      size: 'medium',
      shield: true,
      speed: 9,
      hitDie: 10,
      weaponProficiencies: 'Armas simples e marciais',
      languages: 'Comum',
      active: true,
    })
    .run();
  db.insert(encounters)
    .values({
      id: encounterId,
      campaignId,
      name: 'Primeiro combate',
      status: 'active',
      round: 1,
      activeCombatantId: characterCombatantId,
      startedAt: now,
    })
    .run();
  db.insert(combatants)
    .values([
      {
        id: characterCombatantId,
        encounterId,
        source: 'character',
        characterId,
        name: 'Aventureira',
        size: 'medium',
        dexModifier: abilityModifier(CHARACTER_SCORES.dexterity) ?? 0,
        initiative: 15,
        attacks: [],
        speed: 9,
        attacksPerAction: 1,
      },
      {
        id: monsterCombatantId,
        encounterId,
        source: 'manual',
        name: 'Goblin',
        size: 'small',
        ac: 12,
        hpMax: 12,
        hpCurrent: 12,
        hpTemp: 0,
        conditions: [],
        concentrating: false,
        dexModifier: 2,
        initiative: 8,
        attacks: [MONSTER_ATTACK],
        reminders: [],
        effects: [],
        saveModifiers: {},
        speed: 9,
        attacksPerAction: 1,
      },
    ])
    .run();
  db.insert(tokens)
    .values([
      {
        id: randomUUID(),
        sceneId,
        kind: 'character',
        characterId,
        x: CHARACTER_POSITION.x,
        y: CHARACTER_POSITION.y,
      },
      {
        id: randomUUID(),
        sceneId,
        kind: 'combatant',
        combatantId: monsterCombatantId,
        x: MONSTER_POSITION.x,
        y: MONSTER_POSITION.y,
      },
    ])
    .run();
  return campaignId;
}

export function createTrainingCampaign(db: Db, userId: string, now = new Date()): string {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return db.transaction((tx) => seedTraining(tx, userId, generateInviteCode(), now));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      if (!isInviteCodeCollision(error)) {
        lastError = error;
        break;
      }
      lastError = error;
    }
  }
  throw lastError;
}

export async function deleteTrainingCampaign(deps: TrainingDeps, campaignId: string, userId: string): Promise<boolean> {
  const existing = deps.db
    .select({ trainingUserId: campaigns.trainingUserId })
    .from(campaigns)
    .where(eq(campaigns.id, campaignId))
    .get();
  if (!existing || existing.trainingUserId === null || existing.trainingUserId !== userId) return false;
  if (!(await closeWrites(deps.db, campaignId))) return false;
  try {
    deps.locks.abandonCampaign(campaignId);
    deps.hub.kick(campaignId, userId);
    return deps.db.transaction((tx) => {
      const current = tx
        .select({ trainingUserId: campaigns.trainingUserId })
        .from(campaigns)
        .where(eq(campaigns.id, campaignId))
        .get();
      if (!current || current.trainingUserId === null || current.trainingUserId !== userId) return false;
      tx.delete(scenes).where(eq(scenes.campaignId, campaignId)).run();
      tx.delete(campaigns)
        .where(and(eq(campaigns.id, campaignId), eq(campaigns.trainingUserId, userId)))
        .run();
      return true;
    });
  } finally {
    openWrites(deps.db, campaignId);
  }
}

export async function cleanupExpiredTraining(
  deps: TrainingDeps,
  options: { limit?: number; userId?: string; now?: Date } = {},
): Promise<number> {
  const limit = options.limit ?? TRAINING_SWEEP_LIMIT;
  const now = options.now ?? new Date();
  const cutoff = now.getTime() - TRAINING_INACTIVITY_MS;
  const cutoffSeconds = Math.floor(cutoff / 1000);
  const conditions = [
    isNotNull(campaigns.trainingUserId),
    or(
      sql`coalesce(${campaigns.lastActivityAt}, ${campaigns.createdAt}) < ${cutoffSeconds}`,
      sql`json_extract(${users.onboarding}, '$.trainingCompletedAt') IS NOT NULL`,
    ),
  ];
  if (options.userId) conditions.push(eq(campaigns.trainingUserId, options.userId));
  const rows = deps.db
    .select({
      campaignId: campaigns.id,
      userId: campaigns.trainingUserId,
      onboarding: users.onboarding,
      createdAt: campaigns.createdAt,
      lastActivityAt: campaigns.lastActivityAt,
    })
    .from(campaigns)
    .innerJoin(users, eq(users.id, campaigns.trainingUserId))
    .where(and(...conditions))
    .orderBy(asc(sql`coalesce(${campaigns.lastActivityAt}, ${campaigns.createdAt})`))
    .limit(limit * 2)
    .all();

  let deleted = 0;
  for (const row of rows) {
    if (!row.userId) continue;
    const state = normalizeOnboarding(row.onboarding);
    const lastActivity = row.lastActivityAt ?? row.createdAt;
    let expired = lastActivity.getTime() < cutoff;
    if (!expired && state.trainingCompletedAt !== null) {
      const role = trainingRole(deps.db, row.userId, state.role);
      expired = trainingComplete(role, trainingFacts(deps.db, row.campaignId, row.userId));
    }
    if (!expired) continue;
    if (await deleteTrainingCampaign(deps, row.campaignId, row.userId)) {
      deleted++;
      if (deleted >= limit) break;
    }
  }
  return deleted;
}
