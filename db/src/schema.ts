import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import {
  ABILITIES,
  AREA_COLORS,
  AREA_SHAPES,
  COMBATANT_SOURCES,
  ENCOUNTER_STATUSES,
  QUEST_STATUSES,
  ROLES,
  SIZES,
  SUMMON_INITIATIVE_MODES,
  TOKEN_KINDS,
  WORLD_ENTRY_TYPES,
  WORLD_VISIBILITIES,
  type Ability,
  type ActiveCondition,
  type CombatEffect,
  type AbilityScores,
  type ArmorTraining,
  type Attack,
  type ChatMention,
  type Coins,
  type CombatReminder,
  type DeathSaves,
  type HitDie,
  type MultiPolygon,
  type OnboardingState,
  type RewardDistributionResponse,
  type SaveBonuses,
  type Skill,
  type Spell,
  type SpellSlot,
} from '@quest-fast/shared';

/**
 * MVP phase 0. The schema grows by migration, never by retroactive edit —
 * the character, asset and feed tables below are phase 1; combat and world
 * tables come in the next phases.
 */

const now = sql`(unixepoch())`;

/** The profile comes from Discord and is refreshed on every login. */
export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    discordId: text('discord_id').notNull(),
    name: text('name').notNull(),
    avatarUrl: text('avatar_url'),
    onboarding: text('onboarding', { mode: 'json' })
      .$type<OnboardingState>()
      .notNull()
      .default({ role: null, tourCompletedAt: null, hintsSeen: [], inviteSharedAt: null }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [uniqueIndex('users_discord_id_idx').on(table.discordId)],
);

/**
 * The session lives on the server so that logout can truly invalidate it; the
 * cookie carries only the id.
 */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)],
);

export const campaigns = sqliteTable(
  'campaigns',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    /** Visible only to the master; the read route omits it for a player. */
    inviteCode: text('invite_code').notNull(),
    /** The group chest's coins; items live in `group_items`. */
    coins: text('coins', { mode: 'json' }).$type<Coins>().notNull().default({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }),
    // Phase 4: the scene open for the table. No foreign key, for the same
    // reason as `encounters.active_combatant_id`; deleting the scene clears it.
    activeSceneId: text('active_scene_id'),
    /**
     * Set while the campaign is archived: members still read it, and no route
     * writes to it but (un)archiving, leaving and removing a member (#197).
     */
    archivedAt: integer('archived_at', { mode: 'timestamp' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [uniqueIndex('campaigns_invite_code_idx').on(table.inviteCode)],
);

/**
 * The single source of authorization: every campaign route resolves the role
 * here. The (campaign, user) pair is unique — there is no duplicate
 * membership.
 */
export const campaignMembers = sqliteTable(
  'campaign_members',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ROLES }).notNull(),
    joinedAt: integer('joined_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    uniqueIndex('campaign_members_campaign_user_idx').on(table.campaignId, table.userId),
    index('campaign_members_user_id_idx').on(table.userId),
  ],
);

export const campaignBans = sqliteTable(
  'campaign_bans',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [uniqueIndex('campaign_bans_campaign_user_idx').on(table.campaignId, table.userId)],
);

/** Row types. The API-facing shapes live in `@quest-fast/shared`. */
export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type SessionRow = typeof sessions.$inferSelect;
export type CampaignRow = typeof campaigns.$inferSelect;
export type CampaignMemberRow = typeof campaignMembers.$inferSelect;

// --- Phase 1 -----------------------------------------------------------------

/**
 * Uploads live on local disk behind this table (campaign, relative path, mime,
 * size). The same abstraction will hold the VTT's map images in a later change.
 */
export const assets = sqliteTable(
  'assets',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    uploadedById: text('uploaded_by_id')
      .notNull()
      .references(() => users.id),
    /** Relative path under the uploads directory; the served URL derives from it. */
    path: text('path').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [index('assets_campaign_id_idx').on(table.campaignId)],
);

/**
 * A D&D 5e sheet, born inside the campaign (decision 9). The owner edits it;
 * every campaign member can read it. Scores, skills and attacks are JSON.
 */
export const characters = sqliteTable(
  'characters',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    race: text('race').notNull(),
    class: text('class').notNull(),
    level: integer('level').notNull(),
    abilityScores: text('ability_scores', { mode: 'json' }).$type<AbilityScores>().notNull(),
    hp: integer('hp').notNull(),
    ac: integer('ac').notNull(),
    skills: text('skills', { mode: 'json' }).$type<Skill[]>().notNull(),
    saves: text('saves', { mode: 'json' }).$type<Ability[]>().notNull(),
    attacks: text('attacks', { mode: 'json' }).$type<Attack[]>().notNull(),
    features: text('features', { mode: 'json' }).$type<string[]>().notNull(),
    description: text('description').notNull().default(''),
    avatarAssetId: text('avatar_asset_id').references(() => assets.id, { onDelete: 'set null' }),
    // Official D&D 2024 sheet. Every column has a constant default, which
    // SQLite requires to add it to a table that already has rows.
    subclass: text('subclass').notNull().default(''),
    background: text('background').notNull().default(''),
    alignment: text('alignment').notNull().default(''),
    experience: integer('experience').notNull().default(0),
    pendingMilestones: integer('pending_milestones').notNull().default(0),
    size: text('size', { enum: SIZES }).notNull().default('medium'),
    shield: integer('shield', { mode: 'boolean' }).notNull().default(false),
    /** Meters, as the Portuguese sheet writes it. */
    speed: real('speed').notNull().default(9),
    /** Attacks of one Attack action; null reads them from the class and level. */
    attacksPerAction: integer('attacks_per_action'),
    hitDie: integer('hit_die').$type<HitDie>().notNull().default(8),
    initiativeBonus: integer('initiative_bonus').notNull().default(0),
    passivePerceptionBonus: integer('passive_perception_bonus').notNull().default(0),
    expertise: text('expertise', { mode: 'json' }).$type<Skill[]>().notNull().default([]),
    armorTraining: text('armor_training', { mode: 'json' }).$type<ArmorTraining[]>().notNull().default([]),
    weaponProficiencies: text('weapon_proficiencies').notNull().default(''),
    toolProficiencies: text('tool_proficiencies').notNull().default(''),
    speciesTraits: text('species_traits', { mode: 'json' }).$type<string[]>().notNull().default([]),
    feats: text('feats', { mode: 'json' }).$type<string[]>().notNull().default([]),
    spellcastingAbility: text('spellcasting_ability', { enum: ABILITIES }),
    spellBonus: integer('spell_bonus').notNull().default(0),
    spellSlots: text('spell_slots', { mode: 'json' }).$type<SpellSlot[]>().notNull().default([]),
    spells: text('spells', { mode: 'json' }).$type<Spell[]>().notNull().default([]),
    appearance: text('appearance').notNull().default(''),
    languages: text('languages').notNull().default(''),
    equipment: text('equipment').notNull().default(''),
    attunedItems: text('attuned_items', { mode: 'json' }).$type<string[]>().notNull().default([]),
    coins: text('coins', { mode: 'json' }).$type<Coins>().notNull().default({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }),
    // Session state, changed by the owner while playing. The migration that
    // adds `hp_current` fills it from `hp`, so existing sheets start full.
    hpCurrent: integer('hp_current').notNull().default(0),
    hpTemp: integer('hp_temp').notNull().default(0),
    hitDiceSpent: integer('hit_dice_spent').notNull().default(0),
    deathSaves: text('death_saves', { mode: 'json' }).$type<DeathSaves>().notNull().default({ successes: 0, failures: 0 }),
    heroicInspiration: integer('heroic_inspiration', { mode: 'boolean' }).notNull().default(false),
    // Phase 2: the sheet is the single source of truth for a character's
    // conditions and concentration, in and out of combat.
    conditions: text('conditions', { mode: 'json' }).$type<ActiveCondition[]>().notNull().default([]),
    concentrating: integer('concentrating', { mode: 'boolean' }).notNull().default(false),
    // The one character a player brings to the table in this campaign; the
    // others stay in the gallery (dead, retired or waiting).
    active: integer('active', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    index('characters_campaign_id_idx').on(table.campaignId),
    index('characters_owner_id_idx').on(table.ownerId),
    uniqueIndex('characters_one_active_idx')
      .on(table.campaignId, table.ownerId)
      .where(sql`active = 1`),
  ],
);

/**
 * The session feed: the realtime channel of the campaign. `secret` events are
 * written here for the master but never leave the server towards a player.
 */
export const sessionEvents = sqliteTable(
  'session_events',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    type: text('type').notNull().default('roll'),
    secret: integer('secret', { mode: 'boolean' }).notNull().default(false),
    payload: text('payload', { mode: 'json' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [index('session_events_campaign_created_idx').on(table.campaignId, table.createdAt)],
);

export type AssetRow = typeof assets.$inferSelect;
export type CharacterRow = typeof characters.$inferSelect;
export type SessionEventRow = typeof sessionEvents.$inferSelect;

/**
 * A campaign item. `character_id` null is the group chest; set means the item
 * sits on that character's sheet. Moving part of a quantity splits the row,
 * and deleting the character returns its items to the chest.
 */
export const groupItems = sqliteTable(
  'group_items',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    characterId: text('character_id').references(() => characters.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    quantity: integer('quantity').notNull(),
    note: text('note').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    index('group_items_campaign_id_idx').on(table.campaignId),
    index('group_items_character_id_idx').on(table.characterId),
  ],
);

export type GroupItemRow = typeof groupItems.$inferSelect;

/**
 * A reward distribution the master applied, keyed by the client's request id
 * so a resend applies nothing twice; a different body under the same id is
 * refused. The stored result answers the replay.
 */
export const rewardDistributions = sqliteTable(
  'reward_distributions',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    requestId: text('request_id').notNull(),
    requestHash: text('request_hash').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    result: text('result', { mode: 'json' }).$type<RewardDistributionResponse>().notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    uniqueIndex('reward_distributions_campaign_request_idx').on(table.campaignId, table.requestId),
    index('reward_distributions_campaign_id_idx').on(table.campaignId),
  ],
);

export type RewardDistributionRow = typeof rewardDistributions.$inferSelect;

// --- Phase 2: combat and bestiary ---------------------------------------------


/**
 * The campaign's bestiary, typed by the master. Combatants copy its values,
 * so editing an entry never changes an encounter in progress.
 */
export const statblocks = sqliteTable(
  'statblocks',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    size: text('size', { enum: SIZES }).notNull().default('medium'),
    creatureType: text('creature_type').notNull().default(''),
    challengeRating: text('challenge_rating').notNull().default(''),
    ac: integer('ac').notNull(),
    hpAverage: integer('hp_average').notNull(),
    hpFormula: text('hp_formula').notNull().default(''),
    speed: text('speed').notNull().default(''),
    initiativeBonus: integer('initiative_bonus').notNull().default(0),
    abilityScores: text('ability_scores', { mode: 'json' }).$type<AbilityScores>().notNull(),
    /** Proficient saves with the book's bonus; the others roll the ability modifier. */
    saveBonuses: text('save_bonuses', { mode: 'json' }).$type<SaveBonuses>().notNull().default({}),
    attacks: text('attacks', { mode: 'json' }).$type<Attack[]>().notNull(),
    traits: text('traits').notNull().default(''),
    actions: text('actions').notNull().default(''),
    reactions: text('reactions').notNull().default(''),
    /** Multiattack: copied to each combatant made from this entry. */
    attacksPerAction: integer('attacks_per_action').notNull().default(1),
    /** The creature's picture: its tokens show it where a character shows its avatar. */
    imageAssetId: text('image_asset_id').references(() => assets.id, { onDelete: 'set null' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [index('statblocks_campaign_id_idx').on(table.campaignId)],
);

/**
 * The turn is kept by identity (`activeCombatantId`), not by position, so
 * adding or removing a combatant never moves it to someone else. `version`
 * grows with every change and orders the realtime messages on the client.
 */
export const encounters = sqliteTable(
  'encounters',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    status: text('status', { enum: ENCOUNTER_STATUSES }).notNull().default('preparing'),
    round: integer('round').notNull().default(0),
    // No foreign key: combatants reference the encounter, and the cycle would
    // only add ordering trouble. The server keeps it consistent.
    activeCombatantId: text('active_combatant_id'),
    version: integer('version').notNull().default(0),
    startedAt: integer('started_at', { mode: 'timestamp' }),
    endedAt: integer('ended_at', { mode: 'timestamp' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    index('encounters_campaign_id_idx').on(table.campaignId),
    // At most one active encounter per campaign; any number in preparation.
    uniqueIndex('encounters_one_active_idx')
      .on(table.campaignId)
      .where(sql`status = 'active'`),
  ],
);

/**
 * One participant of an encounter. Its `id` is stable: the VTT token will
 * anchor on it. A combatant from a character stores neither hit points, armor
 * class, conditions nor concentration — it reads and writes the sheet — so
 * those columns are null for it.
 */
export const combatants = sqliteTable(
  'combatants',
  {
    id: text('id').primaryKey(),
    encounterId: text('encounter_id')
      .notNull()
      .references(() => encounters.id, { onDelete: 'cascade' }),
    source: text('source', { enum: COMBATANT_SOURCES }).notNull(),
    characterId: text('character_id').references(() => characters.id, { onDelete: 'cascade' }),
    /** Where the values were copied from; kept only as a reference. */
    statblockId: text('statblock_id').references(() => statblocks.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    size: text('size', { enum: SIZES }).notNull().default('medium'),
    ac: integer('ac'),
    hpMax: integer('hp_max'),
    hpCurrent: integer('hp_current'),
    hpTemp: integer('hp_temp'),
    conditions: text('conditions', { mode: 'json' }).$type<ActiveCondition[]>(),
    concentrating: integer('concentrating', { mode: 'boolean' }),
    /** Initiative tie-breaker, copied from the sheet or the statblock. */
    dexModifier: integer('dex_modifier').notNull().default(0),
    /** Added to Dexterity when the server rolls a monster's initiative; a
     * character's comes from the sheet at roll time. */
    initiativeBonus: integer('initiative_bonus').notNull().default(0),
    initiative: integer('initiative'),
    /** The master's order among combatants still tied after Dexterity. */
    tieOrder: integer('tie_order').notNull().default(0),
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    attacks: text('attacks', { mode: 'json' }).$type<Attack[]>().notNull().default([]),
    /** Saved to keep concentration; a character's comes from the sheet. */
    constitutionModifier: integer('constitution_modifier').notNull().default(0),
    /**
     * The six save modifiers, copied from the statblock; a character's come
     * from the sheet. Empty on a row stored before them: Constitution falls
     * back to `constitution_modifier`, the rest to 0.
     */
    saveModifiers: text('save_modifiers', { mode: 'json' }).$type<Partial<Record<Ability, number>>>().notNull().default({}),
    /**
     * Temporary effects (Shield of Faith, Aid, Slow). They belong to this
     * fight, so they stay here even for a character: the sheet never changes.
     */
    effects: text('effects', { mode: 'json' }).$type<CombatEffect[]>().notNull().default([]),
    /** What is left for the table to resolve. Belongs to this fight, so it stays here even for a character. */
    reminders: text('reminders', { mode: 'json' }).$type<CombatReminder[]>().notNull().default([]),
    /** The round of the last death save rolled: a player rolls once per turn. */
    deathSaveRound: integer('death_save_round'),
    /** Metres; a character's comes from the sheet. */
    speed: real('speed').notNull().default(9),
    /** Multiattack; a character's comes from the sheet. */
    attacksPerAction: integer('attacks_per_action').notNull().default(1),
    // The current turn (the reaction: since its own turn last began). Back to
    // the defaults whenever this combatant's turn begins.
    actionUsed: integer('action_used', { mode: 'boolean' }).notNull().default(false),
    bonusActionUsed: integer('bonus_action_used', { mode: 'boolean' }).notNull().default(false),
    reactionUsed: integer('reaction_used', { mode: 'boolean' }).notNull().default(false),
    attacksLeft: integer('attacks_left').notNull().default(0),
    extraActions: integer('extra_actions').notNull().default(0),
    dashes: integer('dashes').notNull().default(0),
    /** Metres walked this turn. */
    movementUsed: real('movement_used').notNull().default(0),
    // Summons and other creatures a player controls (#114). Never on a
    // character, whose sheet already has an owner.
    /** The player who acts with it; null for the master's. Open to the table while set. */
    controllerId: text('controller_id').references(() => users.id, { onDelete: 'set null' }),
    /** Who added it: a player's own summon is theirs to edit while they control it. */
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** The combatant that summoned it, in the same encounter. No foreign key, as `active_combatant_id`. */
    summonerId: text('summoner_id'),
    /** Ends when the summoner's concentration ends. */
    summonConcentration: integer('summon_concentration', { mode: 'boolean' }).notNull().default(false),
    /** `withSummoner`: the summoner's count, right after it; its own `initiative` is then unused. */
    initiativeMode: text('initiative_mode', { enum: SUMMON_INITIATIVE_MODES }).notNull().default('own'),
    /** Its own turns left before it ends; null for no limit. */
    roundsLeft: integer('rounds_left'),
    /**
     * Came in as a summon (tied to a summoner, or made by its player). Kept
     * for good: the summoner may leave and the control change hands, and it
     * still leaves when the fight ends. A creature only handed to a player is
     * not one.
     */
    summoned: integer('summoned', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    index('combatants_encounter_id_idx').on(table.encounterId),
    index('combatants_character_id_idx').on(table.characterId),
    index('combatants_controller_id_idx').on(table.controllerId),
  ],
);

export type StatblockRow = typeof statblocks.$inferSelect;
export type EncounterRow = typeof encounters.$inferSelect;
export type CombatantRow = typeof combatants.$inferSelect;

// --- Phase 4: battlefield ------------------------------------------------------

/**
 * A map the master shows the table. The image is a normalised asset (JPEG, at
 * most 4096 px), and `map_width`/`map_height` are its pixels: the space of the
 * grid, the tokens and the fog. The fog columns arrive now so its delivery
 * needs no migration. `version` orders the realtime messages, as in combat.
 */
export const scenes = sqliteTable(
  'scenes',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // Restrict: the server deletes the scene first, then its asset.
    mapAssetId: text('map_asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'restrict' }),
    mapWidth: integer('map_width').notNull(),
    mapHeight: integer('map_height').notNull(),
    gridEnabled: integer('grid_enabled', { mode: 'boolean' }).notNull().default(true),
    /** Map pixels; the server starts it at `map_width / 30`. */
    gridCellSize: real('grid_cell_size').notNull(),
    gridOffsetX: real('grid_offset_x').notNull().default(0),
    gridOffsetY: real('grid_offset_y').notNull().default(0),
    snapToGrid: integer('snap_to_grid', { mode: 'boolean' }).notNull().default(true),
    /** How strongly the grid lines show, 0 to 1; 0 hides them and the grid still holds. */
    gridOpacity: real('grid_opacity').notNull().default(0.6),
    fogEnabled: integer('fog_enabled', { mode: 'boolean' }).notNull().default(false),
    fogRevealed: text('fog_revealed', { mode: 'json' }).$type<MultiPolygon>().notNull().default([]),
    version: integer('version').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [index('scenes_campaign_id_idx').on(table.campaignId)],
);

export type SceneRow = typeof scenes.$inferSelect;

/**
 * A token on a scene. A character's and a combatant's read their name and size
 * from the origin, so `label` and `size` are only set on a free token. A
 * character has at most one token per scene, and so does a combatant; a
 * character in an encounter keeps its character token, so nobody is drawn
 * twice. Removing the origin removes the token. `x`/`y` are its centre in map
 * pixels.
 */
export const tokens = sqliteTable(
  'tokens',
  {
    id: text('id').primaryKey(),
    sceneId: text('scene_id')
      .notNull()
      .references(() => scenes.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: TOKEN_KINDS }).notNull(),
    characterId: text('character_id').references(() => characters.id, { onDelete: 'cascade' }),
    combatantId: text('combatant_id').references(() => combatants.id, { onDelete: 'cascade' }),
    /** The bestiary entry a free token was copied from; kept only as a reference. */
    statblockId: text('statblock_id').references(() => statblocks.id, { onDelete: 'set null' }),
    label: text('label'),
    size: text('size', { enum: SIZES }),
    x: real('x').notNull(),
    y: real('y').notNull(),
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    // Both also serve the scene's token list (`scene_id` leads them); SQLite
    // lets the null of the other kinds repeat.
    uniqueIndex('tokens_scene_character_idx').on(table.sceneId, table.characterId),
    uniqueIndex('tokens_scene_combatant_idx').on(table.sceneId, table.combatantId),
    index('tokens_character_id_idx').on(table.characterId),
    index('tokens_combatant_id_idx').on(table.combatantId),
  ],
);

export type TokenRow = typeof tokens.$inferSelect;

/**
 * A persistent area template on a scene (#113). Measures in metres, so a
 * recalibrated grid resizes it; `x`/`y` are its origin in map pixels. An area
 * following a token takes the token's centre as its origin and goes with it.
 * Whoever made it may move and remove it, besides the master.
 */
export const sceneAreas = sqliteTable(
  'scene_areas',
  {
    id: text('id').primaryKey(),
    sceneId: text('scene_id')
      .notNull()
      .references(() => scenes.id, { onDelete: 'cascade' }),
    shape: text('shape', { enum: AREA_SHAPES }).notNull(),
    size: real('size').notNull(),
    width: real('width').notNull(),
    x: real('x').notNull(),
    y: real('y').notNull(),
    angle: real('angle').notNull().default(0),
    name: text('name').notNull(),
    tint: text('tint', { enum: AREA_COLORS }).notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
    anchorTokenId: text('anchor_token_id').references(() => tokens.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    index('scene_areas_scene_id_idx').on(table.sceneId),
    index('scene_areas_anchor_token_id_idx').on(table.anchorTokenId),
    index('scene_areas_created_by_idx').on(table.createdBy),
  ],
);

export type SceneAreaRow = typeof sceneAreas.$inferSelect;

// --- Table chat ---------------------------------------------------------------

/**
 * The table chat, apart from the game: never in `session_events`, so the feed
 * stays the game's and the chat keeps its own history (the latest
 * `CHAT_LIMITS.retained` messages of each campaign). A removed message keeps
 * its row, with no text, so a reply quoting it can say so.
 */
export const chatMessages = sqliteTable(
  'chat_messages',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    /** Plain text; empty once removed. */
    body: text('body').notNull(),
    /** Resolved on send against the members of that moment. */
    mentions: text('mentions', { mode: 'json' }).$type<ChatMention[]>().notNull(),
    /** The quoted message falls out of the history before the reply does: then the quote is gone. */
    replyToId: text('reply_to_id').references((): AnySQLiteColumn => chatMessages.id, { onDelete: 'set null' }),
    removedAt: integer('removed_at', { mode: 'timestamp' }),
    removedBy: text('removed_by').references(() => users.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(now),
  },
  (table) => [
    index('chat_messages_campaign_created_idx').on(table.campaignId, table.createdAt),
    index('chat_messages_reply_to_idx').on(table.replyToId),
  ],
);

export type ChatMessageRow = typeof chatMessages.$inferSelect;

/**
 * Phase 3: the campaign's world. NPCs, places, quests and session journals
 * the master writes. `gm_notes` is never sent to a player; `some` reveals
 * the entry only to the players in `world_entry_viewers`.
 */
export const worldEntries = sqliteTable(
  'world_entries',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    type: text('type', { enum: WORLD_ENTRY_TYPES }).notNull(),
    title: text('title').notNull(),
    /** Markdown, rendered without raw HTML. */
    body: text('body').notNull().default(''),
    gmNotes: text('gm_notes').notNull().default(''),
    visibility: text('visibility', { enum: WORLD_VISIBILITIES }).notNull().default('private'),
    /** Quests only. */
    questStatus: text('quest_status', { enum: QUEST_STATUSES }),
    /** Journals only: `AAAA-MM-DD`, so text order is date order. */
    sessionDate: text('session_date'),
    imageAssetId: text('image_asset_id').references(() => assets.id, { onDelete: 'set null' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index('world_entries_campaign_id_idx').on(table.campaignId)],
);

/** The players a `some` entry is revealed to. */
export const worldEntryViewers = sqliteTable(
  'world_entry_viewers',
  {
    entryId: text('entry_id')
      .notNull()
      .references(() => worldEntries.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('world_entry_viewers_entry_user_idx').on(table.entryId, table.userId),
    index('world_entry_viewers_user_idx').on(table.userId),
  ],
);

export type WorldEntryRow = typeof worldEntries.$inferSelect;
