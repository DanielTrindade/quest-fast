import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { Hono, type Context as HonoContext } from 'hono';
import { campaignMembers, characters, combatants, encounters, scenes, statblocks, tokens, type CombatantRow, type EncounterRow } from '@quest-fast/db';
import {
  COMBAT_LIMITS as C,
  EFFECT_LIMITS,
  ENCOUNTER_LIMITS as E,
  EXHAUSTION_MAX,
  HP_OPERATIONS,
  STATBLOCK_LIMITS as S,
  abilityModifier,
  applyHpChange,
  damageReminders,
  damageUnderEffects,
  deathSaveFailure,
  deathSaveOutcome,
  deathSaveStatus,
  effectiveHpMax,
  hasPreviousTurn,
  initiative as sheetInitiative,
  isCondition,
  isDefeated,
  isHit,
  isOpenToTable,
  tickSummonRounds,
  NO_SUMMON_LINK,
  SUMMON_LIMITS,
  summonLinkError,
  validateSummonSheet,
  type SummonInitiativeMode,
  type SummonLinkInput,
  type SummonSheetInput,
  isRollMode,
  isSize,
  keepsConcentration,
  nextTurn,
  pendingReminders,
  numberCopies,
  parseEffectInput,
  previousTurn,
  removeCondition,
  BONUS_TOO_BIG,
  bonusFits,
  readRollBonus,
  rollAttackHit,
  rollTest,
  type ParsedBonus,
  rollDamage,
  hasDamage,
  noRoll,
  rollDice,
  setCondition,
  setEffect,
  tickEffects,
  TURN_LIMITS,
  grantAction,
  isAttacksPerAction,
  isSpeed,
  refundTurn,
  spendTurn,
  speedFromText,
  tickConditions,
  attackSpend,
  damageAfterSave,
  failsSaveOutright,
  rollSave,
  saveConditions,
  saveModifiers,
  storedAttack,
  type AttackCost,
  type ActiveCondition,
  type CombatEffect,
  healthBand,
  type CombatPayload,
  type CombatReminder,
  type DeathSaves,
  type EncounterListItem,
  type HpOperation,
  type RollMode,
  type RollPayload,
  type SaveRoll,
  type Attack,
  type SessionEvent,
} from '@quest-fast/shared';
import type { Context } from '../context.ts';
import { recordCombatEvent, recordRollEvent } from '../events/feed.ts';
import type { Viewer } from '../events/hub.ts';
import { requireAuth, requireCampaignRole } from '../middleware.ts';
import { boundedInteger, parseAttack, shortText } from '../validation.ts';
import { releaseTurnDrags } from '../scenes/fight.ts';
import { bumpScenes, publishScenes, scenesShowing } from '../scenes/store.ts';
import { placeBesideSummoner } from '../scenes/summon-token.ts';
import { clearEffects, recordEndedEffects, settleEffects, writeEffects, type Actor, type EndedEffect } from './effects.ts';
import { projectEncounter } from './projection.ts';
import {
  attacksOf,
  effectiveInitiative,
  findEncounter,
  followsIdOf,
  loadEncounter,
  missingInitiative,
  queueOrder,
  saveModifierOf,
  turnOrder,
  type Executor,
  type LoadedCombatant,
  type LoadedEncounter,
} from './state.ts';
import { beginTurn, budgetOf, writeBudget } from './turn.ts';
import { maybeCompleteTraining } from '../training/service.ts';
import { endCombatant, handOffTurn, isSummon, recordSummon, releaseSummons, settleSummons, startEffectsOf } from './leave.ts';

type Status = 403 | 404 | 409 | 422;

/**
 * Why a combat request was refused. Thrown inside the transaction, so nothing
 * it touched is kept. A stale turn (409) also answers with the current state.
 */
class Refusal extends Error {
  readonly status: Status;
  readonly withState: boolean;

  constructor(status: Status, message: string, withState = false) {
    super(message);
    this.status = status;
    this.withState = withState;
  }
}

function refuse(status: Status, message: string, withState = false): never {
  throw new Refusal(status, message, withState);
}

const MASTER_ONLY = 'Ação permitida apenas ao mestre.';
const NOT_FOUND = 'Encontro não encontrado.';
const COMBATANT_NOT_FOUND = 'Combatente não encontrado.';

type Mutation = {
  tx: Executor;
  loaded: LoadedEncounter;
  viewer: Viewer;
  /** Feed events to publish once the transaction commits. */
  events: SessionEvent[];
  /** Sheets this change wrote: every other open encounter of theirs is published too. */
  characters: Set<string>;
  /** Scenes this change wrote beyond those showing the encounter: a token that joined it. */
  scenes: Set<string>;
  userName: string;
};

function source(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

function requireMaster(viewer: Viewer) {
  if (viewer.role !== 'master') refuse(403, MASTER_ONLY);
}

function requireOpen(encounter: EncounterRow) {
  if (encounter.status === 'ended') refuse(409, 'Este combate já terminou.');
}

/** A combatant the viewer may know about; a hidden one does not exist for a player. */
function findCombatant(mutation: Mutation, combatantId: string): LoadedCombatant {
  const combatant = mutation.loaded.combatants.find((candidate) => candidate.row.id === combatantId);
  if (!combatant || (combatant.row.hidden && mutation.viewer.role !== 'master')) refuse(404, COMBATANT_NOT_FOUND);
  return combatant;
}

function setEncounter(mutation: Mutation, changes: Partial<EncounterRow>) {
  mutation.tx.update(encounters).set(changes).where(eq(encounters.id, mutation.loaded.encounter.id)).run();
  // Whoever takes the turn starts it whole, going back included.
  if (changes.activeCombatantId !== undefined) beginTurn(mutation.tx, changes.activeCombatantId);
}

function rollInitiative(
  mutation: Mutation,
  combatant: LoadedCombatant,
  options: { mode: RollMode; secret: boolean; extra?: ParsedBonus },
) {
  const { row, sheet } = combatant;
  const bonus = sheet ? sheetInitiative(sheet) : row.dexModifier + row.initiativeBonus;
  const result = rollTestWith(bonus, options.mode, options.extra);
  mutation.tx.update(combatants).set({ initiative: result.total }).where(eq(combatants.id, row.id)).run();
  mutation.events.push(
    recordRollEvent(mutation.tx, {
      campaignId: mutation.loaded.encounter.campaignId,
      userId: mutation.viewer.userId,
      userName: mutation.userName,
      // A hidden combatant's roll would give it away, and so would any roll
      // of an encounter the players cannot see yet.
      secret: options.secret || row.hidden || mutation.loaded.encounter.status === 'preparing',
      payload: {
        kind: 'roll',
        ...result,
        rollKind: 'initiative',
        ability: 'dexterity',
        characterName: combatant.name,
        ...(row.characterId ? { characterId: row.characterId } : {}),
      },
    }),
  );
}

/**
 * The situational modifiers a request carries, read before anything is
 * rolled or spent: a typo refuses the whole request.
 */
function parseBonus(value: unknown): { roll?: ParsedBonus; damage?: ParsedBonus } {
  const read = readRollBonus(value);
  if ('error' in read) refuse(422, read.error);
  return read;
}

/** A d20 test with the situational modifier, within the dice limits of one roll. */
function rollTestWith(modifier: number, mode: RollMode, extra: ParsedBonus | undefined) {
  if (extra && !bonusFits({ dice: 1, modifier }, extra)) refuse(422, BONUS_TOO_BIG);
  return rollTest(modifier, mode, extra);
}

function parseMode(value: unknown): RollMode {
  if (value === undefined) return 'normal';
  if (!isRollMode(value)) refuse(422, 'Modo de rolagem inválido.');
  return value;
}

function parseInitiativeValue(value: unknown): number {
  const parsed = boundedInteger(value, E.initiative.min, E.initiative.max);
  if (parsed === undefined) refuse(422, `A iniciativa deve ser um número entre ${E.initiative.min} e ${E.initiative.max}.`);
  return parsed;
}

function parseHidden(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') refuse(422, 'Valor inválido para "escondido".');
  return value;
}

/**
 * Copies of a bestiary entry joining the encounter, numbered among those
 * already in it. Each copy keeps the entry's values: editing it later never
 * changes the fight. Returns the new combatants' ids.
 */
// --- Control and summons (#114) ---------------------------------------------------

/** The columns that say who acts with a creature and how it is tied to its summoner. */
type Control = Pick<
  CombatantRow,
  'controllerId' | 'createdBy' | 'summonerId' | 'summonConcentration' | 'initiativeMode' | 'roundsLeft' | 'summoned'
>;

/** A creature of the master's, summoned by nobody: what every copy gets when nothing is said. */
function masterControl(mutation: Mutation): Control {
  return { ...controlColumns(null, NO_SUMMON_LINK), createdBy: mutation.viewer.userId };
}

function controlColumns(controllerId: string | null, link: SummonLinkInput, summoned = link.summonerId !== null): Omit<Control, 'createdBy'> {
  return {
    controllerId,
    summoned,
    summonerId: link.summonerId,
    summonConcentration: link.concentration,
    initiativeMode: link.initiativeMode,
    roundsLeft: link.rounds,
  };
}

/** A player of the campaign, or null; the master never controls a creature this way. */
function parseController(mutation: Mutation, value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') refuse(422, 'Controlador inválido.');
  const member = mutation.tx
    .select({ role: campaignMembers.role })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, mutation.loaded.encounter.campaignId), eq(campaignMembers.userId, value)))
    .get();
  if (member?.role !== 'player') refuse(422, 'O controlador precisa ser um jogador da campanha.');
  return value;
}

/**
 * How a creature is tied to its summoner. `adding` summons join the
 * summoner's, which may not pass the limit; `self` is the combatant being
 * edited, never its own summoner.
 */
function parseLink(mutation: Mutation, value: unknown, adding: number, self?: string): SummonLinkInput {
  if (value === undefined || value === null) return NO_SUMMON_LINK;
  if (typeof value !== 'object') refuse(422, LINK_INVALID);
  const raw = value as Record<string, unknown>;
  const summonerId = raw.summonerId ?? null;
  const concentration = raw.concentration ?? false;
  const rounds = raw.rounds ?? null;
  if (summonerId !== null && typeof summonerId !== 'string') refuse(422, LINK_INVALID);
  if (typeof concentration !== 'boolean') refuse(422, LINK_INVALID);
  if (rounds !== null && typeof rounds !== 'number') refuse(422, LINK_INVALID);
  const link: SummonLinkInput = {
    summonerId,
    initiativeMode: (raw.initiativeMode ?? 'own') as SummonInitiativeMode,
    concentration,
    rounds,
  };
  const error = summonLinkError(link);
  if (error) refuse(422, error);
  if (link.summonerId !== null) {
    if (link.summonerId === self) refuse(422, 'Um combatente não invoca a si mesmo.');
    const summoner = mutation.loaded.combatants.find((combatant) => combatant.row.id === link.summonerId);
    if (!summoner || (summoner.row.hidden && mutation.viewer.role !== 'master')) {
      refuse(422, 'Quem fez a invocação não está neste encontro.');
    }
    // Up the summoner's own chain the one being edited must not appear: a
    // loop would leave both out of the turn order for good.
    if (self && summonedBy(mutation.loaded, summoner.row.id).has(self)) {
      refuse(422, 'Esse vínculo faria uma invocação ter sido invocada por ela mesma.');
    }
    // A summon held by a concentration already gone would leave at once.
    if (link.concentration && !summoner.concentrating) refuse(409, `${summoner.name} não está concentrando.`);
    const kept = mutation.loaded.combatants.filter(
      (combatant) => combatant.row.summonerId === link.summonerId && combatant.row.id !== self,
    ).length;
    if (kept + adding > SUMMON_LIMITS.perSummoner) {
      refuse(422, `Limite de ${SUMMON_LIMITS.perSummoner} invocações por conjurador.`);
    }
  }
  return link;
}

const LINK_INVALID = 'Vínculo da invocação inválido.';

/** A combatant and everyone up its chain of summoners, loops cut short. */
function summonedBy(loaded: LoadedEncounter, combatantId: string): Set<string> {
  const byId = new Map(loaded.combatants.map((combatant) => [combatant.row.id, combatant]));
  const chain = new Set<string>();
  let current: string | null = combatantId;
  while (current !== null && !chain.has(current)) {
    chain.add(current);
    current = byId.get(current)?.row.summonerId ?? null;
  }
  return chain;
}
const HIDDEN_CONTROLLED = 'Uma criatura controlada por um jogador fica à vista da mesa: tire o controle antes de ocultá-la.';

/** A creature the master adds: optionally a player's to act with, and tied to a summoner. */
function parseMasterControl(mutation: Mutation, body: Record<string, unknown>, adding: number, hidden: boolean): Control {
  const controllerId = parseController(mutation, body.controllerId);
  if (controllerId && hidden) refuse(422, HIDDEN_CONTROLLED);
  return { ...controlColumns(controllerId, parseLink(mutation, body.summon, adding)), createdBy: mutation.viewer.userId };
}

function parseAttackList(value: unknown): Attack[] {
  if (!Array.isArray(value) || value.length > S.attacks) refuse(422, `Informe até ${S.attacks} ataques.`);
  return value.map((raw) => {
    const attack = parseAttack(raw);
    if (!attack) refuse(422, 'Cada ataque precisa de nome e de dano como expressão (ex.: 1d8+3).');
    return storedAttack(attack);
  });
}

/**
 * A summon from a simple sheet (#114). A player summons from their own
 * character in the running fight and controls the summon; the master may
 * summon for anyone, in preparation too, and name the controller.
 */
function addSummon(mutation: Mutation, body: Record<string, unknown>) {
  const { tx, loaded, viewer } = mutation;
  const master = viewer.role === 'master';
  if (!master) requireActive(loaded.encounter);
  const raw = source(body.sheet);
  // Each row is parsed first: the sheet's rules read the attacks' fields.
  const attacks = parseAttackList(raw.attacks);
  const sheet = { ...raw, attacks } as unknown as SummonSheetInput;
  const first = Object.values(validateSummonSheet(sheet))[0];
  if (first) refuse(422, first);
  const link = parseLink(mutation, body.summon, 1);
  if (!master) {
    const summoner = loaded.combatants.find((combatant) => combatant.row.id === link.summonerId);
    if (!summoner || summoner.row.source !== 'character' || summoner.ownerId !== viewer.userId) {
      refuse(403, 'Você invoca a partir do seu personagem neste encontro.');
    }
    if (body.controllerId !== undefined && body.controllerId !== viewer.userId) {
      refuse(403, 'Você controla as invocações que faz.');
    }
  }
  const controllerId = master ? parseController(mutation, body.controllerId) : viewer.userId;
  if (loaded.combatants.length + 1 > E.combatants) refuse(422, `Limite de ${E.combatants} combatentes por encontro.`);
  const id = randomUUID();
  tx.insert(combatants)
    .values({
      id,
      encounterId: loaded.encounter.id,
      source: 'manual',
      name: sheet.name.trim(),
      size: sheet.size,
      ac: sheet.ac,
      hpMax: sheet.hp,
      hpCurrent: sheet.hp,
      hpTemp: 0,
      conditions: [],
      concentrating: false,
      initiativeBonus: sheet.initiativeBonus,
      attacks,
      speed: sheet.speed,
      attacksPerAction: sheet.attacksPerAction ?? 1,
      // Made from the simple sheet: a summon, whoever made it.
      ...controlColumns(controllerId, link, true),
      createdBy: viewer.userId,
    })
    .run();
  const summoner = loaded.combatants.find((combatant) => combatant.row.id === link.summonerId);
  // In preparation the fight is the master's alone: nothing of it reaches the map.
  if (summoner && loaded.encounter.status === 'active') {
    const placed = placeBesideSummoner(
      tx,
      loaded.encounter.campaignId,
      { combatantId: summoner.row.id, characterId: summoner.row.characterId },
      { combatantId: id, size: sheet.size },
    );
    if (placed) mutation.scenes.add(placed);
  }
  tellJoined(mutation, [id]);
}

/** The feed tells each summon that came in, and who summoned it. */
function tellJoined(mutation: Mutation, ids: readonly string[]) {
  const current = loadEncounter(mutation.tx, mutation.loaded.encounter);
  const byId = new Map(current.combatants.map((combatant) => [combatant.row.id, combatant]));
  for (const id of ids) {
    const summon = byId.get(id);
    if (!summon || !isSummon(summon.row)) continue;
    const summoner = summon.row.summonerId !== null ? byId.get(summon.row.summonerId) : undefined;
    tellSummon(mutation, summon, { action: 'joined', ...(summoner ? { summonerName: summoner.name } : {}) });
  }
}

function insertCopies(
  mutation: Mutation,
  statblockId: string,
  count: number,
  hpMode: unknown,
  hidden: boolean,
  control: Control = masterControl(mutation),
): string[] {
  const { tx, loaded } = mutation;
  const statblock = tx
    .select()
    .from(statblocks)
    .where(and(eq(statblocks.id, statblockId), eq(statblocks.campaignId, loaded.encounter.campaignId)))
    .get();
  if (!statblock) refuse(404, 'Criatura não encontrada.');
  if (loaded.combatants.length + count > E.combatants) refuse(422, `Limite de ${E.combatants} combatentes por encontro.`);
  const hp = hpMode ?? 'average';
  if (hp !== 'average' && hp !== 'rolled') refuse(422, 'Escolha PV médio ou rolado.');
  if (hp === 'rolled' && !statblock.hpFormula) refuse(422, `${statblock.name} não tem fórmula de PV para rolar.`);

  // Numbered after every name, hidden ones too: a combatant keeps its name for good (#156).
  const names = numberCopies(statblock.name, count, loaded.combatants.map(({ name }) => name));
  return names.map((name) => {
    // A roll can land below 1 with a negative modifier; a creature starts standing.
    const hpMax = hp === 'rolled' ? Math.max(1, rollDice(statblock.hpFormula)!.total) : statblock.hpAverage;
    const id = randomUUID();
    tx.insert(combatants)
      .values({
        id,
        encounterId: loaded.encounter.id,
        source: 'statblock',
        statblockId: statblock.id,
        name,
        size: statblock.size,
        ac: statblock.ac,
        hpMax,
        hpCurrent: hpMax,
        hpTemp: 0,
        conditions: [],
        concentrating: false,
        dexModifier: abilityModifier(statblock.abilityScores.dexterity) ?? 0,
        initiativeBonus: statblock.initiativeBonus,
        constitutionModifier: abilityModifier(statblock.abilityScores.constitution) ?? 0,
        saveModifiers: saveModifiers(statblock.abilityScores, statblock.saveBonuses),
        attacks: statblock.attacks.map(storedAttack),
        speed: speedFromText(statblock.speed) ?? TURN_LIMITS.defaultSpeed,
        attacksPerAction: statblock.attacksPerAction,
        hidden,
        ...control,
      })
      .run();
    return id;
  });
}

/**
 * A free token copied from the bestiary joins the fight: a copy of its entry
 * becomes a combatant (hidden if the token is) and the token stands for it
 * from then on, where it is. The hit points have one home, the combatant.
 */
function joinToken(mutation: Mutation, body: Record<string, unknown>) {
  const { tx, loaded } = mutation;
  const tokenId = typeof body.tokenId === 'string' ? body.tokenId : '';
  const token = tx
    .select({ id: tokens.id, kind: tokens.kind, statblockId: tokens.statblockId, hidden: tokens.hidden, sceneId: tokens.sceneId })
    .from(tokens)
    .innerJoin(scenes, eq(scenes.id, tokens.sceneId))
    .where(and(eq(tokens.id, tokenId), eq(scenes.campaignId, loaded.encounter.campaignId)))
    .get();
  if (!token) refuse(404, 'Token não encontrado.');
  if (token.kind !== 'free') refuse(409, 'Este token já está ligado a um personagem ou combatente.');
  if (!token.statblockId) refuse(422, 'Só um token do bestiário entra no combate assim; adicione os outros pela fila.');
  const [combatantId] = insertCopies(mutation, token.statblockId, 1, body.hp, token.hidden);
  // The combatant's name and size are the token's from now on.
  tx.update(tokens).set({ kind: 'combatant', combatantId, label: null, size: null }).where(eq(tokens.id, token.id)).run();
  mutation.scenes.add(token.sceneId);
}

function addCombatants(mutation: Mutation, body: Record<string, unknown>) {
  const { tx, loaded } = mutation;
  const encounterId = loaded.encounter.id;
  const campaignId = loaded.encounter.campaignId;
  const hidden = parseHidden(body.hidden);
  const existing = loaded.combatants.length;

  if (body.source === 'character') {
    const characterId = typeof body.characterId === 'string' ? body.characterId : '';
    const sheet = tx
      .select()
      .from(characters)
      .where(and(eq(characters.id, characterId), eq(characters.campaignId, campaignId)))
      .get();
    if (!sheet) refuse(404, 'Personagem não encontrado.');
    if (loaded.combatants.some((combatant) => combatant.row.characterId === sheet.id)) {
      refuse(409, `${sheet.name} já está neste encontro.`);
    }
    if (existing + 1 > E.combatants) refuse(422, `Limite de ${E.combatants} combatentes por encontro.`);
    tx.insert(combatants)
      .values({
        id: randomUUID(),
        encounterId,
        source: 'character',
        characterId: sheet.id,
        name: sheet.name,
        size: sheet.size,
        dexModifier: abilityModifier(sheet.abilityScores.dexterity) ?? 0,
        hidden,
      })
      .run();
    return;
  }

  if (body.source === 'statblock') {
    const statblockId = typeof body.statblockId === 'string' ? body.statblockId : '';
    const count = boundedInteger(body.count ?? 1, 1, E.copies);
    if (count === undefined) refuse(422, `A quantidade deve ser um número entre 1 e ${E.copies}.`);
    tellJoined(mutation, insertCopies(mutation, statblockId, count, body.hp, hidden, parseMasterControl(mutation, body, count, hidden)));
    return;
  }

  if (body.source === 'token') {
    joinToken(mutation, body);
    return;
  }

  if (body.source === 'summon') {
    addSummon(mutation, body);
    return;
  }

  if (body.source === 'manual') {
    const name = shortText(body.name, S.name);
    if (!name) refuse(422, `Informe o nome do combatente, com até ${S.name} caracteres.`);
    const size = body.size ?? 'medium';
    if (!isSize(size)) refuse(422, 'Tamanho inválido.');
    const ac = boundedInteger(body.ac, S.ac.min, S.ac.max);
    if (ac === undefined) refuse(422, `CA deve ser um número entre ${S.ac.min} e ${S.ac.max}.`);
    const hpMax = boundedInteger(body.hp, S.hp.min, S.hp.max);
    if (hpMax === undefined) refuse(422, `PV deve ser um número entre ${S.hp.min} e ${S.hp.max}.`);
    const initiativeBonus = boundedInteger(body.initiativeBonus ?? 0, S.initiativeBonus.min, S.initiativeBonus.max);
    if (initiativeBonus === undefined) {
      refuse(422, `O bônus de iniciativa deve ser um número entre ${S.initiativeBonus.min} e ${S.initiativeBonus.max}.`);
    }
    const initiative = body.initiative === undefined || body.initiative === null ? null : parseInitiativeValue(body.initiative);
    const control = parseMasterControl(mutation, body, 1, hidden);
    if (existing + 1 > E.combatants) refuse(422, `Limite de ${E.combatants} combatentes por encontro.`);
    const id = randomUUID();
    tx.insert(combatants)
      .values({
        id,
        encounterId,
        source: 'manual',
        name,
        size,
        ac,
        hpMax,
        hpCurrent: hpMax,
        hpTemp: 0,
        conditions: [],
        concentrating: false,
        initiativeBonus,
        initiative,
        hidden,
        ...control,
      })
      .run();
    tellJoined(mutation, [id]);
    return;
  }

  refuse(422, 'Origem do combatente inválida: personagem, criatura do bestiário, manual ou invocação.');
}

/** What the controller of a summon they made may change on it; the rest is the master's. */
const CONTROLLER_FIELDS = ['name', 'ac', 'hpMax', 'speed', 'attacksPerAction', 'attacks'];

/**
 * The master edits any combatant; the controller of a summon they made
 * edits its sheet (#114), nothing else.
 */
function requireEditor(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  const { viewer } = mutation;
  if (viewer.role === 'master') return;
  const { row } = combatant;
  const own = row.source !== 'character' && row.controllerId === viewer.userId && row.createdBy === viewer.userId;
  if (!own) refuse(403, 'Só o mestre altera este combatente.');
  if (Object.keys(body).some((key) => !CONTROLLER_FIELDS.includes(key))) {
    refuse(403, 'Da sua invocação, você muda nome, CA, PV, deslocamento e ataques; o resto é do mestre.');
  }
}

function editCombatant(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  const { row } = combatant;
  const changes: Partial<typeof combatants.$inferInsert> = {};
  if (body.hidden !== undefined) changes.hidden = parseHidden(body.hidden);

  const sheetFields = [...CONTROLLER_FIELDS, 'controllerId', 'summon'].filter((key) => body[key] !== undefined);
  if (sheetFields.length > 0 && row.source === 'character') {
    refuse(422, 'Nome, CA, PV, deslocamento e ataques de um personagem são alterados na ficha, e quem o controla é o dono dela.');
  }
  if (body.attacks !== undefined) changes.attacks = parseAttackList(body.attacks);
  if (body.controllerId !== undefined) {
    changes.controllerId = parseController(mutation, body.controllerId);
  }
  if ((changes.hidden ?? row.hidden) && (changes.controllerId !== undefined ? changes.controllerId : row.controllerId)) {
    refuse(422, HIDDEN_CONTROLLED);
  }
  if (body.summon !== undefined) {
    // The edited one counts among the summoner's: it is the one being tied to it.
    const link = parseLink(mutation, body.summon, 1, row.id);
    Object.assign(changes, {
      summonerId: link.summonerId,
      // Tied to a summoner, it is a summon from then on.
      ...(link.summonerId !== null ? { summoned: true } : {}),
      summonConcentration: link.concentration,
      initiativeMode: link.initiativeMode,
      roundsLeft: link.rounds,
    });
    // Leaving its summoner's side, it keeps the count it acted on.
    if (followsIdOf(row) && link.initiativeMode === 'own') changes.initiative = effectiveInitiative(mutation.loaded, combatant);
  }
  if (body.speed !== undefined) {
    if (!isSpeed(body.speed)) refuse(422, `Deslocamento deve estar entre ${TURN_LIMITS.speed.min} e ${TURN_LIMITS.speed.max} metros.`);
    changes.speed = body.speed;
  }
  if (body.attacksPerAction !== undefined) {
    if (!isAttacksPerAction(body.attacksPerAction)) {
      refuse(422, `Ataques por ação deve ser um número entre ${TURN_LIMITS.attacksPerAction.min} e ${TURN_LIMITS.attacksPerAction.max}.`);
    }
    changes.attacksPerAction = body.attacksPerAction;
  }
  if (body.name !== undefined) {
    const name = shortText(body.name, S.name);
    if (!name) refuse(422, `Informe o nome do combatente, com até ${S.name} caracteres.`);
    changes.name = name;
  }
  if (body.ac !== undefined) {
    const ac = boundedInteger(body.ac, S.ac.min, S.ac.max);
    if (ac === undefined) refuse(422, `CA deve ser um número entre ${S.ac.min} e ${S.ac.max}.`);
    changes.ac = ac;
  }
  if (body.hpMax !== undefined) {
    const hpMax = boundedInteger(body.hpMax, S.hp.min, S.hp.max);
    if (hpMax === undefined) refuse(422, `PV deve ser um número entre ${S.hp.min} e ${S.hp.max}.`);
    changes.hpMax = hpMax;
    // In preparation the creature starts full; mid-fight its damage stays.
    // Its effects (Aid) still count on top of the new maximum.
    const effective = effectiveHpMax(hpMax, row.effects);
    changes.hpCurrent =
      mutation.loaded.encounter.status === 'preparing' ? effective : Math.min(row.hpCurrent ?? effective, effective);
  }
  if (Object.keys(changes).length === 0) refuse(422, 'Nada para alterar.');
  mutation.tx.update(combatants).set(changes).where(eq(combatants.id, row.id)).run();
}

/**
 * The scenes an encounter shows on, read before a change: removing a
 * combatant takes its token with it, and a character's token is the sheet's,
 * whose reach follows the turn too.
 */
function scenesOfEncounter(tx: Executor, loaded: LoadedEncounter): string[] {
  return [
    ...new Set([
      ...scenesShowing(tx, { combatantIds: loaded.combatants.map((combatant) => combatant.row.id) }),
      ...loaded.combatants.flatMap((combatant) =>
        combatant.row.characterId ? scenesShowing(tx, { characterId: combatant.row.characterId }) : []),
    ]),
  ];
}

type Waiting = { id: string; characterId: string | null };

/**
 * The control of a creature changed hands or went back to the master
 * (#114), or the fight stopped running, which makes its token the master's:
 * whoever was dragging it lets go, as when the turn moves on.
 */
function controlLost(before: LoadedEncounter, after: LoadedEncounter): Waiting[] {
  const stopped = before.encounter.status === 'active' && after.encounter.status !== 'active';
  return before.combatants
    .filter((combatant) => {
      if (combatant.row.controllerId === null) return false;
      const now = after.combatants.find((candidate) => candidate.row.id === combatant.row.id);
      return stopped || (now !== undefined && now.row.controllerId !== combatant.row.controllerId);
    })
    .map((combatant) => ({ id: combatant.row.id, characterId: null }));
}

/** The turn moved (round 1 opening included): whoever does not hold it now waits. */
function turnWaiters(before: LoadedEncounter, after: LoadedEncounter): Waiting[] {
  const moved = after.encounter.activeCombatantId !== before.encounter.activeCombatantId || after.encounter.round !== before.encounter.round;
  if (!moved || after.encounter.status !== 'active') return [];
  return after.combatants
    .filter((combatant) => combatant.row.id !== after.encounter.activeCombatantId)
    .map((combatant) => ({ id: combatant.row.id, characterId: combatant.row.characterId }));
}

/** A creature that left the fight with its token: what to tell the table. */
export type TokenLeave = {
  loaded: LoadedEncounter;
  scenes: string[];
  waiting: Waiting[];
  /** Sheets whose hit points moved as effects ended (Aid): their other encounters are published too. */
  characters: Set<string>;
  /** The effects that ended with it, as the feed tells them. */
  events: SessionEvent[];
};

/**
 * The master deleted a combatant's token: the creature leaves the fight with
 * it, as if removed from the encounter, with the same effects on the other
 * maps (#156). Not from an ended encounter, which is history, nor while
 * another scene still has a token for it. Runs before the token goes; the
 * token's own scene is left to the caller, which saves and publishes it.
 */
export function leaveWithToken(
  tx: Executor,
  campaignId: string,
  token: { id: string; sceneId: string },
  combatantId: string,
  actor: Actor,
): TokenLeave | null {
  const others = tx
    .select({ id: tokens.id })
    .from(tokens)
    .where(and(eq(tokens.combatantId, combatantId), ne(tokens.id, token.id)))
    .get();
  if (others) return null;
  const row = tx.select({ encounterId: combatants.encounterId }).from(combatants).where(eq(combatants.id, combatantId)).get();
  const encounter = row && findEncounter(tx, campaignId, row.encounterId);
  if (!encounter || encounter.status === 'ended') return null;
  const before = loadEncounter(tx, encounter);
  const scenes = scenesOfEncounter(tx, before).filter((id) => id !== token.sceneId);
  const touched = new Set<string>();
  tx.update(encounters).set({ version: sql`${encounters.version} + 1` }).where(eq(encounters.id, encounter.id)).run();
  const leaving = before.combatants.find((combatant) => combatant.row.id === combatantId)!;
  const ended = endCombatant(tx, before, leaving, touched);
  const events: SessionEvent[] = isSummon(leaving.row)
    ? [recordSummon(tx, campaignId, actor, leaving, { action: 'left', reason: 'dismissed' })]
    : [];
  // The summons its concentration held up leave with it, and so do the effects.
  const settled = settleSummons(tx, campaignId, encounter.id, actor, touched);
  events.push(...settled.events);
  ended.push(...settled.ended, ...settleEffects(tx, encounter, touched));
  const shown = [...new Set([...scenes, ...settled.scenes])].filter((id) => id !== token.sceneId);
  bumpScenes(tx, shown);
  const after = loadEncounter(tx, findEncounter(tx, campaignId, encounter.id)!);
  events.push(...recordEndedEffects(tx, campaignId, actor, ended));
  return { loaded: after, scenes: shown, waiting: turnWaiters(before, after), characters: touched, events };
}

/** After the commit, in the order `mutate` uses: drags released, then the fight and the maps. */
export function publishTokenLeave(deps: Deps, campaignId: string, leave: TokenLeave) {
  for (const combatant of leave.waiting) releaseTurnDrags(deps, combatant);
  for (const event of leave.events) deps.hub.publish(campaignId, event);
  deps.hub.publishCombat(campaignId, (viewer) => projectEncounter(leave.loaded, viewer));
  publishSheetEncounters(deps, campaignId, leave.characters, [leave.loaded.encounter.id]);
  publishScenes(deps, campaignId, leave.scenes);
}

function removeCombatant(mutation: Mutation, combatant: LoadedCombatant) {
  // Aid ends with the fight: a character leaves with the sheet's maximum.
  tellEnded(mutation, endCombatant(mutation.tx, mutation.loaded, combatant, mutation.characters));
  if (isSummon(combatant.row)) tellSummon(mutation, combatant, { action: 'left', reason: 'dismissed' });
}

function actorOf(mutation: Mutation) {
  return { userId: mutation.viewer.userId, userName: mutation.userName };
}

function tellSummon(mutation: Mutation, summon: LoadedCombatant, change: Parameters<typeof recordSummon>[4]) {
  mutation.events.push(recordSummon(mutation.tx, mutation.loaded.encounter.campaignId, actorOf(mutation), summon, change));
}

/** The master removes anyone; a controller dismisses a creature they control (#114). */
function requireRemover(mutation: Mutation, combatant: LoadedCombatant) {
  if (mutation.viewer.role === 'master') return;
  if (combatant.row.source === 'character' || combatant.ownerId !== mutation.viewer.userId) {
    refuse(403, 'Só o mestre tira um combatente do encontro; você dispensa as criaturas que controla.');
  }
}

function setInitiative(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  const { viewer } = mutation;
  const master = viewer.role === 'master';
  const follows = followsIdOf(combatant.row);
  if (follows && mutation.loaded.combatants.some((other) => other.row.id === follows)) {
    refuse(409, `${combatant.name} age junto com quem a invocou; mude para a própria vez antes de rolar.`);
  }
  if (!master) {
    if (combatant.ownerId !== viewer.userId) refuse(403, 'Você só rola a iniciativa do seu personagem e das criaturas que controla.');
    if (body.value !== undefined) refuse(403, 'Só o mestre atribui um valor de iniciativa.');
    if (combatant.row.initiative !== null) refuse(409, 'Sua iniciativa já foi rolada neste combate.');
  }
  const mode = parseMode(body.mode);
  // Only on a rolled d20: a typed value is final.
  const extra = parseBonus(body.bonus).roll;

  if (body.value !== undefined) {
    mutation.tx
      .update(combatants)
      .set({ initiative: parseInitiativeValue(body.value) })
      .where(eq(combatants.id, combatant.row.id))
      .run();
    return;
  }
  if (body.secret !== undefined && typeof body.secret !== 'boolean') refuse(422, 'Valor inválido para "secreta".');
  // The master's rolls for monsters are secret unless told otherwise; an
  // ally's roll (a character, a creature a player controls) is the table's business.
  const secret = master ? ((body.secret as boolean | undefined) ?? !openToTable(combatant)) : false;
  rollInitiative(mutation, combatant, { mode, secret, extra });
}

function changeTurn(mutation: Mutation, body: Record<string, unknown>) {
  const { loaded, viewer } = mutation;
  const { encounter } = loaded;
  if (encounter.status !== 'active') refuse(409, 'O combate não está em andamento.');
  const direction = body.direction;
  if (direction !== 'next' && direction !== 'previous') refuse(422, 'Direção inválida: próximo ou anterior.');

  // Going back and opening round 1 are the master's alone, whatever the turn.
  if (direction === 'previous' || encounter.round === 0) requireMaster(viewer);

  // A player sees `null` while a hidden combatant acts; that is still a match.
  // The round tells two turns of the same combatant apart: with one combatant
  // standing, the id alone would let a repeated request pass again.
  const expected = body.expectedActiveCombatantId ?? null;
  const active = loaded.combatants.find((combatant) => combatant.row.id === encounter.activeCombatantId);
  const seen = viewer.role !== 'master' && active?.row.hidden ? null : encounter.activeCombatantId;
  if (expected !== seen || body.expectedRound !== encounter.round) {
    refuse(409, 'O turno mudou enquanto você decidia. Confira a vez atual.', true);
  }

  if (direction === 'previous') {
    if (encounter.round === 0) refuse(409, 'A primeira rodada ainda não começou.');
    const order = turnOrder(loaded);
    // An empty step would still bump the version and reach the whole table.
    if (!hasPreviousTurn(order, encounter.activeCombatantId, encounter.round)) refuse(409, 'Ainda não há turno anterior.');
    const previous = previousTurn(order, encounter.activeCombatantId, encounter.round);
    setEncounter(mutation, { activeCombatantId: previous.activeId, round: previous.round });
    return;
  }

  if (encounter.round === 0) {
    const missing = missingInitiative(loaded);
    if (missing.length > 0) {
      refuse(409, `Falta iniciativa: ${missing.map((combatant) => combatant.name).join(', ')}.`);
    }
    const first = nextTurn(turnOrder(loaded), null, 1);
    if (!first.activeId) refuse(409, 'Não há combatentes de pé para começar.');
    setEncounter(mutation, { activeCombatantId: first.activeId, round: 1 });
    return;
  }

  if (viewer.role !== 'master' && active?.ownerId !== viewer.userId) {
    refuse(403, 'Só o mestre passa a vez de outro combatente.');
  }
  // Durations run out at the end of the affected combatant's own turn.
  if (active) {
    const { remaining, expired } = tickConditions(active.conditions);
    for (const condition of expired) tell(mutation, active, { kind: 'combat.condition', ...about(mutation, active), action: 'expired', condition });
    if (active.row.characterId) {
      mutation.tx.update(characters).set({ conditions: remaining }).where(eq(characters.id, active.row.characterId)).run();
      mutation.characters.add(active.row.characterId);
    } else {
      mutation.tx.update(combatants).set({ conditions: remaining }).where(eq(combatants.id, active.row.id)).run();
    }
    // Durations in rounds count down even when none runs out.
    if (active.effects.some((effect) => effect.duration === 'rounds')) {
      const ticked = tickEffects(active.effects);
      writeEffects(mutation.tx, active, ticked.remaining, mutation.characters);
      tellEnded(mutation, ticked.expired.map((effect) => ({ bearer: active, effect })));
    }
  }
  const next = nextTurn(turnOrder(loaded), encounter.activeCombatantId, encounter.round);
  // A summon's duration counts its own turns (#114): at 0 it leaves once the
  // turn has passed on, even when nobody else is left to take it.
  const duration = active ? tickSummonRounds(active.row.roundsLeft) : null;
  const expires = active && duration?.expired ? active : null;
  if (active && duration && !expires && duration.roundsLeft !== active.row.roundsLeft) {
    mutation.tx.update(combatants).set({ roundsLeft: duration.roundsLeft }).where(eq(combatants.id, active.row.id)).run();
  }
  setEncounter(mutation, { activeCombatantId: next.activeId, round: next.round });
  // Read again: the one taking the turn may be the one whose turn just ended.
  const current = loadEncounter(mutation.tx, encounter);
  const taking = current.combatants.find((combatant) => combatant.row.id === next.activeId && combatant.row.id !== expires?.row.id);
  if (taking) tellEnded(mutation, startEffectsOf(mutation.tx, taking, mutation.characters));
  const expiring = expires && current.combatants.find((combatant) => combatant.row.id === expires.row.id);
  if (expiring) {
    tellEnded(mutation, endCombatant(mutation.tx, loadEncounter(mutation.tx, encounter), expiring, mutation.characters));
    tellSummon(mutation, expiring, { action: 'left', reason: 'duration' });
  }
}

function startEncounter(mutation: Mutation) {
  const { tx, loaded } = mutation;
  const { encounter } = loaded;
  requireMaster(mutation.viewer);
  if (encounter.status !== 'preparing') refuse(409, 'Este combate já começou.');
  const running = tx
    .select({ id: encounters.id })
    .from(encounters)
    .where(and(eq(encounters.campaignId, encounter.campaignId), eq(encounters.status, 'active')))
    .get();
  if (running) refuse(409, 'Já há um combate em andamento nesta campanha. Encerre-o antes de começar outro.');
  setEncounter(mutation, { status: 'active', round: 0, activeCombatantId: null, startedAt: new Date() });
  mutation.events.push(
    recordCombatEvent(tx, {
      campaignId: encounter.campaignId,
      userId: mutation.viewer.userId,
      userName: mutation.userName,
      payload: { kind: 'combat.started', encounterId: encounter.id, encounterName: encounter.name },
    }),
  );
}

function endEncounter(mutation: Mutation) {
  const { tx, loaded } = mutation;
  const { encounter } = loaded;
  requireMaster(mutation.viewer);
  if (encounter.status !== 'active') refuse(409, 'Este combate não está em andamento.');
  setEncounter(mutation, { status: 'ended', activeCombatantId: null, endedAt: new Date() });
  // Effects live in the fight: they all end with it, and Aid's hit points go.
  for (const combatant of loaded.combatants) clearEffects(tx, combatant, mutation.characters);
  // So do the summons (#114), with their tokens; a creature the master only
  // handed to a player stays, with the history.
  for (const summon of loaded.combatants.filter((combatant) => isSummon(combatant.row))) {
    tx.delete(combatants).where(eq(combatants.id, summon.row.id)).run();
    tellSummon(mutation, summon, { action: 'left', reason: 'ended' });
  }
  // A condition stays on the sheet after the fight, but its duration in
  // rounds means nothing outside of it.
  for (const combatant of loaded.combatants) {
    if (!combatant.row.characterId || !combatant.conditions.some((active) => active.roundsLeft !== undefined)) continue;
    const conditions = combatant.conditions.map(({ roundsLeft: _roundsLeft, ...active }) => active);
    tx.update(characters).set({ conditions }).where(eq(characters.id, combatant.row.characterId)).run();
    mutation.characters.add(combatant.row.characterId);
  }
  mutation.events.push(
    recordCombatEvent(tx, {
      campaignId: encounter.campaignId,
      userId: mutation.viewer.userId,
      userName: mutation.userName,
      payload: {
        kind: 'combat.ended',
        encounterId: encounter.id,
        encounterName: encounter.name,
        rounds: encounter.round,
        defeated: queueOrder(loaded)
          .filter((combatant) => combatant.row.source !== 'character' && combatant.hpCurrent <= 0)
          .map((combatant) => ({ name: combatant.name, hidden: combatant.row.hidden })),
      },
    }),
  );
}

function setTieOrder(mutation: Mutation, body: Record<string, unknown>) {
  const ids = body.combatantIds;
  const known = new Set(mutation.loaded.combatants.map((combatant) => combatant.row.id));
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => typeof id === 'string' && known.has(id))
  ) {
    refuse(422, 'Informe os combatentes empatados na ordem desejada.');
  }
  ids.forEach((id: string, index) => {
    mutation.tx.update(combatants).set({ tieOrder: index }).where(eq(combatants.id, id)).run();
  });
}

// --- Hit points, conditions, concentration and death saves ------------------------

function requireActive(encounter: EncounterRow) {
  if (encounter.status !== 'active') refuse(409, 'O combate não está em andamento.');
}

function requireOwnOrMaster(mutation: Mutation, combatant: LoadedCombatant) {
  if (mutation.viewer.role !== 'master' && combatant.ownerId !== mutation.viewer.userId) {
    refuse(403, 'Você só altera o seu próprio personagem.');
  }
}

type Vitals = Partial<{
  hpCurrent: number;
  hpTemp: number;
  conditions: ActiveCondition[];
  concentrating: boolean;
  /** Only a character has them. */
  deathSaves: DeathSaves;
}>;

/**
 * Writes each value where it lives: a character's on the sheet, everyone
 * else's on the combatant. Reminders always stay on the combatant, and only
 * the ones still meaningful after the change are kept.
 */
function writeVitals(mutation: Mutation, combatant: LoadedCombatant, vitals: Vitals, reminders = combatant.row.reminders) {
  const { tx } = mutation;
  const { row } = combatant;
  if (row.characterId) {
    if (Object.keys(vitals).length > 0) {
      tx.update(characters).set({ ...vitals, updatedAt: new Date() }).where(eq(characters.id, row.characterId)).run();
      mutation.characters.add(row.characterId);
      // The same character in another encounter: its reminders follow the sheet too.
      settleCharacterReminders(tx, row.characterId, row.id);
    }
  } else {
    const { deathSaves: _deathSaves, ...own } = vitals;
    if (Object.keys(own).length > 0) tx.update(combatants).set(own).where(eq(combatants.id, row.id)).run();
  }
  const kept = pendingReminders(reminders, {
    hpCurrent: vitals.hpCurrent ?? combatant.hpCurrent,
    concentrating: vitals.concentrating ?? combatant.concentrating,
  });
  if (JSON.stringify(kept) !== JSON.stringify(row.reminders)) {
    tx.update(combatants).set({ reminders: kept }).where(eq(combatants.id, row.id)).run();
  }
}

function isHpOperation(value: unknown): value is HpOperation {
  return typeof value === 'string' && (HP_OPERATIONS as readonly string[]).includes(value);
}

function changeHitPoints(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  const { operation } = body;
  if (!isHpOperation(operation)) refuse(422, 'Operação inválida: dano, cura ou temporários.');
  const amount = boundedInteger(body.amount, C.hpAmount.min, C.hpAmount.max);
  if (amount === undefined) refuse(422, `A quantidade deve ser um número entre ${C.hpAmount.min} e ${C.hpAmount.max}.`);
  applyHitPoints(mutation, combatant, operation, amount);
}

/**
 * One change of hit points with everything it sets off: the reminders a hit
 * leaves, the death saves a recovery resets, and the feed. `reminders` is the
 * list to start from, so a pending damage can be consumed in the same write.
 */
function applyHitPoints(
  mutation: Mutation,
  combatant: LoadedCombatant,
  operation: HpOperation,
  amount: number,
  reminders = combatant.row.reminders,
) {
  const before = { hpCurrent: combatant.hpCurrent, hpTemp: combatant.hpTemp };
  const { hitPoints, fell, rose } = applyHpChange(before, operation, amount, combatant.hpMax);
  // Damage always counts, even at 0: it is a death save failure to record.
  if (operation !== 'damage' && hitPoints.hpCurrent === before.hpCurrent && hitPoints.hpTemp === before.hpTemp) {
    refuse(409, operation === 'heal' ? `${combatant.name} já está com os PV cheios.` : `${combatant.name} já tem PV temporários iguais ou maiores.`);
  }

  const vitals: Vitals = { ...hitPoints };
  // Back on their feet, a character starts the death saves over.
  if (rose && combatant.sheet) vitals.deathSaves = { successes: 0, failures: 0 };
  // The fall ends the concentration: no save to keep it, and its pending ones go.
  const concentrating = keepsConcentration(combatant.concentrating, hitPoints.hpCurrent);
  if (concentrating !== combatant.concentrating) vitals.concentrating = concentrating;
  const drafts =
    operation === 'damage'
      ? damageReminders({ amount, hpCurrentBefore: before.hpCurrent, concentrating, source: combatant.row.source })
      : [];
  const created = drafts.map((draft) => ({ id: randomUUID(), ...draft }) as CombatReminder);
  writeVitals(mutation, combatant, vitals, [...reminders, ...created]);

  // Temporary hit points stay out of the feed. The hit that takes a monster
  // down is told once, as its defeat.
  if (operation === 'temp') return;
  const kind = operation === 'heal' ? 'combat.heal' : fell && combatant.row.source !== 'character' ? 'combat.defeated' : 'combat.damage';
  tell(mutation, combatant, {
    kind,
    ...about(mutation, combatant),
    // What was healed, not what was asked: healing stops at the maximum.
    amount: operation === 'heal' ? hitPoints.hpCurrent - before.hpCurrent : amount,
    hpCurrent: hitPoints.hpCurrent,
    hpMax: combatant.hpMax,
    band: healthBand(hitPoints.hpCurrent, combatant.hpMax),
    ...(fell && combatant.row.source === 'character' ? { fell: true as const } : {}),
  });
}

/** Who an event is about, as the feed stores it. */
function about(mutation: Mutation, combatant: LoadedCombatant) {
  return { encounterId: mutation.loaded.encounter.id, combatantId: combatant.row.id, name: combatant.name, source: combatant.row.source };
}

/** Writes a fight event; a hidden combatant's stays the master's, even once revealed. */
function tell(mutation: Mutation, combatant: LoadedCombatant, payload: CombatPayload) {
  mutation.events.push(
    recordCombatEvent(mutation.tx, {
      campaignId: mutation.loaded.encounter.campaignId,
      userId: mutation.viewer.userId,
      userName: mutation.userName,
      secret: combatant.row.hidden,
      payload,
    }),
  );
}

/** Only the name of an effect reaches the feed: on a monster, the numbers are the master's. */
function tellEffect(mutation: Mutation, bearer: LoadedCombatant, action: 'applied' | 'removed' | 'expired', effect: CombatEffect) {
  tell(mutation, bearer, { kind: 'combat.effect', ...about(mutation, bearer), action, effect: { id: effect.id, name: effect.name } });
}

function tellEnded(mutation: Mutation, ended: EndedEffect[]) {
  const actor = { userId: mutation.viewer.userId, userName: mutation.userName };
  mutation.events.push(...recordEndedEffects(mutation.tx, mutation.loaded.encounter.campaignId, actor, ended));
}

function parseCondition(param: string | undefined, body: Record<string, unknown>): ActiveCondition {
  if (!isCondition(param)) refuse(422, 'Condição desconhecida.');
  const active: ActiveCondition = { condition: param };
  if (param === 'exhaustion') {
    const level = boundedInteger(body.level, 1, EXHAUSTION_MAX);
    if (level === undefined) refuse(422, `Informe o nível de exaustão, de 1 a ${EXHAUSTION_MAX}.`);
    active.level = level;
  } else if (body.level !== undefined) {
    refuse(422, 'Só a exaustão tem nível.');
  }
  if (body.roundsLeft !== undefined && body.roundsLeft !== null) {
    const roundsLeft = boundedInteger(body.roundsLeft, C.conditionRounds.min, C.conditionRounds.max);
    if (roundsLeft === undefined) refuse(422, `A duração vai de ${C.conditionRounds.min} a ${C.conditionRounds.max} rodadas.`);
    active.roundsLeft = roundsLeft;
  }
  return active;
}

function applyCondition(mutation: Mutation, combatant: LoadedCombatant, active: ActiveCondition) {
  const conditions = setCondition(combatant.conditions, active);
  if (JSON.stringify(conditions) === JSON.stringify(combatant.conditions)) refuse(409, 'Essa condição já está assim.');
  writeVitals(mutation, combatant, { conditions });
  tell(mutation, combatant, { kind: 'combat.condition', ...about(mutation, combatant), action: 'applied', condition: active });
}

function dropCondition(mutation: Mutation, combatant: LoadedCombatant, param: string | undefined) {
  if (!isCondition(param)) refuse(422, 'Condição desconhecida.');
  const removed = combatant.conditions.find(({ condition }) => condition === param);
  if (!removed) refuse(409, `${combatant.name} não está com essa condição.`);
  writeVitals(mutation, combatant, { conditions: removeCondition(combatant.conditions, param) });
  tell(mutation, combatant, { kind: 'combat.condition', ...about(mutation, combatant), action: 'removed', condition: removed });
}

function setConcentration(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  if (typeof body.concentrating !== 'boolean') refuse(422, 'Valor inválido para "concentrando".');
  if (body.concentrating === combatant.concentrating) {
    refuse(409, body.concentrating ? `${combatant.name} já está concentrando.` : `${combatant.name} não está concentrando.`);
  }
  if (body.concentrating && !keepsConcentration(true, combatant.hpCurrent)) {
    refuse(409, `${combatant.name} está caído e não consegue se concentrar.`);
  }
  writeVitals(mutation, combatant, { concentrating: body.concentrating });
}

/** A reminder still pending on this combatant; one that lost its meaning no longer exists. */
function findReminder(combatant: LoadedCombatant, id: unknown, kind?: CombatReminder['kind']): CombatReminder {
  const reminder = pendingReminders(combatant.row.reminders, combatant).find(
    (candidate) => candidate.id === id && (!kind || candidate.kind === kind),
  );
  if (!reminder) refuse(404, 'Lembrete não encontrado.');
  return reminder;
}

function withoutReminder(combatant: LoadedCombatant, reminder: CombatReminder): CombatReminder[] {
  return combatant.row.reminders.filter((candidate) => candidate.id !== reminder.id);
}

/**
 * Rolls a death save on the server, or records failures from damage taken at
 * 0 hit points. A player rolls on their own turn, once per round; the master
 * may roll again to correct a mistake.
 */
function deathSave(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  const { row, sheet, name } = combatant;
  if (!sheet) refuse(422, 'Só personagens fazem teste contra a morte.');
  if (combatant.hpCurrent > 0) refuse(409, `${name} não está caído.`);
  const status = deathSaveStatus(sheet.deathSaves);
  if (status === 'dead') refuse(409, `${name} já falhou em três testes contra a morte.`);

  if (body.failures !== undefined) {
    if (body.mode !== undefined) refuse(422, 'Vantagem e desvantagem valem só para a rolagem.');
    if (body.failures !== 1 && body.failures !== 2) refuse(422, 'Registre uma ou duas falhas.');
    const reminders =
      body.reminderId === undefined ? row.reminders : withoutReminder(combatant, findReminder(combatant, body.reminderId, 'deathFailure'));
    const saves = deathSaveFailure(sheet.deathSaves, body.failures);
    writeVitals(mutation, combatant, { deathSaves: saves }, reminders);
    tell(mutation, combatant, { kind: 'combat.deathSave', ...about(mutation, combatant), failures: body.failures, saves, outcome: deathSaveStatus(saves) });
    return;
  }

  if (status === 'stable') refuse(409, `${name} está estável e não rola mais testes contra a morte.`);
  const mode = parseMode(body.mode);
  const { encounter } = mutation.loaded;
  if (mutation.viewer.role !== 'master') {
    if (encounter.activeCombatantId !== row.id) refuse(409, 'Role o teste contra a morte na sua vez.');
    if (row.deathSaveRound === encounter.round) refuse(409, 'Você já rolou o teste contra a morte nesta rodada.');
  }
  // Under advantage or disadvantage, the kept die decides, a natural 20 or 1 included:
  // with no modifier, the total of a single d20 is that die.
  const roll = rollDice('1d20', mode)!;
  const d20 = roll.total;
  const outcome = deathSaveOutcome(d20, sheet.deathSaves);
  const vitals: Vitals = { deathSaves: outcome.saves };
  if (outcome.hpCurrent !== undefined) vitals.hpCurrent = outcome.hpCurrent;
  writeVitals(mutation, combatant, vitals);
  mutation.tx.update(combatants).set({ deathSaveRound: encounter.round }).where(eq(combatants.id, row.id)).run();
  tell(mutation, combatant, {
    kind: 'combat.deathSave',
    ...about(mutation, combatant),
    d20,
    ...(mode === 'normal' ? {} : { mode, rolls: [roll.dice[0]!.value, roll.dice[1]!.value] as [number, number] }),
    saves: outcome.saves,
    outcome: outcome.status,
  });
}

/**
 * The Constitution save a concentration reminder asks for. It answers the
 * reminder; keeping or ending the concentration is the table's call.
 */
function concentrationSave(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  if (typeof body.reminderId !== 'string') refuse(422, 'Informe o lembrete da salvaguarda.');
  const reminder = findReminder(combatant, body.reminderId, 'concentration');
  if (reminder.kind !== 'concentration') refuse(404, 'Lembrete não encontrado.');
  const mode = parseMode(body.mode);
  const extra = parseBonus(body.bonus).roll;
  if (body.secret !== undefined && typeof body.secret !== 'boolean') refuse(422, 'Valor inválido para "secreta".');
  const { row } = combatant;
  // A monster's roll is the master's unless told otherwise; a character's is the table's.
  const secret = mutation.viewer.role === 'master' ? ((body.secret as boolean | undefined) ?? !openToTable(combatant)) : false;
  const bonus = saveModifierOf(combatant, 'constitution');
  const result = rollTestWith(bonus, mode, extra);
  mutation.events.push(
    recordRollEvent(mutation.tx, {
      campaignId: mutation.loaded.encounter.campaignId,
      userId: mutation.viewer.userId,
      userName: mutation.userName,
      secret: secret || row.hidden,
      payload: {
        kind: 'roll',
        ...result,
        rollKind: 'save',
        ability: 'constitution',
        characterName: combatant.name,
        concentrationDc: reminder.dc,
        ...(row.characterId ? { characterId: row.characterId } : {}),
      },
    }),
  );
  writeVitals(mutation, combatant, {}, withoutReminder(combatant, reminder));
}

/** An ally open to the table: a character, or a creature a player controls (#114). */
function openToTable(combatant: LoadedCombatant): boolean {
  return isOpenToTable({ source: combatant.row.source, controllerId: combatant.row.controllerId });
}

/**
 * How the feed redacts it: an ally's numbers are the table's, a monster's the
 * master's. A creature a player controls counts as an ally.
 */
function sourceOf(combatant: LoadedCombatant): 'character' | 'monster' {
  return openToTable(combatant) ? 'character' : 'monster';
}

/**
 * What using a row costs its user: on its own turn, the row's cost (an
 * attack of an Attack action, the action, the bonus action or the reaction);
 * out of turn it is an opportunity attack, the reaction. A target's save is
 * free. Before round 1 nobody's turn has begun, and nothing is counted.
 */
function attackCost(tx: Executor, encounter: EncounterRow, combatant: LoadedCombatant, cost: AttackCost): string | null {
  if (encounter.round === 0) return null;
  const spend = attackSpend(cost, encounter.activeCombatantId === combatant.row.id);
  const result = spendTurn(budgetOf(combatant.row), spend, combatant.attacksPerAction);
  if (!result.ok) return result.error;
  writeBudget(tx, combatant.row.id, result.budget);
  return null;
}

function spendOnAttack(mutation: Mutation, combatant: LoadedCombatant, cost: AttackCost) {
  const refused = attackCost(mutation.tx, mutation.loaded.encounter, combatant, cost);
  if (refused) refuse(422, refused);
}

/**
 * An attack rolled from the sheet of a character fighting in the campaign's
 * running encounter costs the same as one rolled from the combat. Returns
 * why it is refused, or null; the caller publishes the encounter it changed.
 */
export function spendSheetAttack(tx: Executor, campaignId: string, characterId: string, cost: AttackCost): string | null {
  const running = tx
    .select({ id: encounters.id })
    .from(encounters)
    .innerJoin(combatants, eq(combatants.encounterId, encounters.id))
    .where(and(eq(encounters.campaignId, campaignId), eq(encounters.status, 'active'), eq(combatants.characterId, characterId)))
    .get();
  if (!running) return null;
  const loaded = loadEncounter(tx, findEncounter(tx, campaignId, running.id)!);
  const combatant = loaded.combatants.find((candidate) => candidate.row.characterId === characterId);
  return combatant ? attackCost(tx, loaded.encounter, combatant, cost) : null;
}

const ECONOMY = ['action', 'bonusAction', 'reaction', 'dash'] as const;
type Economy = (typeof ECONOMY)[number];

function parseEconomy(value: unknown): Economy {
  if (!(ECONOMY as readonly unknown[]).includes(value)) refuse(422, 'Escolha ação, ação bônus, reação ou Disparada.');
  return value as Economy;
}

/**
 * The turn's economy outside the attack: spending an action, the bonus
 * action, the reaction or a Dash (the owner on their own turn, the reaction at
 * any time); giving one back and granting an extra action are the master's.
 */
function changeEconomy(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  const { encounter } = mutation.loaded;
  if (encounter.round === 0) refuse(409, 'A primeira rodada ainda não começou.');
  const budget = budgetOf(combatant.row);
  const master = mutation.viewer.role === 'master';

  if (body.grant !== undefined) {
    requireMaster(mutation.viewer);
    if (body.grant !== 'action') refuse(422, 'Só uma ação pode ser concedida.');
    writeBudget(mutation.tx, combatant.row.id, grantAction(budget));
    return;
  }
  if (body.refund !== undefined) {
    requireMaster(mutation.viewer);
    writeBudget(mutation.tx, combatant.row.id, refundTurn(budget, parseEconomy(body.refund)));
    return;
  }
  const spend = parseEconomy(body.spend);
  const ownTurn = encounter.activeCombatantId === combatant.row.id;
  if (!master && spend !== 'reaction' && !ownTurn) refuse(403, 'Fora do seu turno, só a reação pode ser usada.');
  const result = spendTurn(budget, spend, combatant.attacksPerAction);
  if (!result.ok) refuse(422, result.error);
  writeBudget(mutation.tx, combatant.row.id, result.budget);
}

/**
 * The targets of an attack, all checked before anything is spent or rolled:
 * an invalid one refuses the whole use. Older clients send `targetId`, read
 * as a list of one. Only a save row (an area: Bola de Fogo) takes more than
 * one; an attack roll has a single target.
 */
function parseTargets(mutation: Mutation, attacker: LoadedCombatant, chosen: Attack, body: Record<string, unknown>): LoadedCombatant[] {
  const raw = body.targetIds !== undefined
    ? body.targetIds
    : body.targetId === undefined || body.targetId === null ? [] : [body.targetId];
  if (!Array.isArray(raw) || raw.some((id) => typeof id !== 'string')) refuse(422, 'Alvo inválido.');
  const ids = raw as string[];
  if (ids.length > C.attackTargets) refuse(422, `Escolha até ${C.attackTargets} alvos.`);
  if (ids.length > 1 && chosen.kind !== 'save') refuse(422, 'Um ataque com rolagem de acerto tem um alvo só.');
  if (new Set(ids).size !== ids.length) refuse(422, 'Cada alvo entra uma vez só.');
  return ids.map((id) => {
    const target = findCombatant(mutation, id);
    if (target.row.id === attacker.row.id) refuse(422, 'Escolha outro combatente como alvo.');
    return target;
  });
}

/** Who a target is in the event. A hidden one is marked, so a player's copy leaves it out. */
function aimedAt(target: LoadedCombatant) {
  return {
    combatantId: target.row.id,
    name: target.name,
    source: sourceOf(target),
    ...(target.row.hidden ? { hidden: true as const } : {}),
  };
}

/** One target's save, rolled here so the table waits for no one. It costs the target nothing. */
function targetSave(target: LoadedCombatant, chosen: Extract<Attack, { kind: 'save' }>): SaveRoll {
  return rollSave(
    saveModifierOf(target, chosen.saveAbility),
    chosen.dc,
    failsSaveOutright(chosen.saveAbility, target.conditions, target.hpCurrent === 0),
    undefined,
    saveConditions(chosen.saveAbility, target.conditions),
  );
}

/**
 * An attack, rolled on the server. With a target, the attack roll is
 * compared with its AC and a hit rolls the damage, left pending on the
 * target for the master to apply. Without one, only the attack roll is made
 * and its damage can be rolled later, once. A save row may hit several
 * targets: its cost is paid once, its damage rolled once, and each target
 * rolls its own save and gets its own pending damage. Reactions happen out of
 * turn, so the turn is not checked.
 */
function attack(mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) {
  const { row } = combatant;
  if (isDefeated({ source: row.source, hpCurrent: combatant.hpCurrent }) || combatant.hpCurrent === 0) {
    refuse(409, `${combatant.name} está fora de combate.`);
  }
  const index = body.attackIndex;
  const chosen = typeof index === 'number' && Number.isInteger(index) ? attacksOf(combatant)[index] : undefined;
  if (!chosen) refuse(422, 'Ataque inválido.');
  const mode = parseMode(body.mode);
  // A save row has no roll of its own: only the damage's modifier counts there.
  const extra = parseBonus(body.bonus);
  if (chosen.kind === 'save' && mode !== 'normal') {
    refuse(422, 'Vantagem e desvantagem não se aplicam a um ataque por salvaguarda.');
  }
  if (body.secret !== undefined && typeof body.secret !== 'boolean') refuse(422, 'Valor inválido para "secreta".');
  const master = mutation.viewer.role === 'master';
  if (!master && body.secret === true) refuse(403, 'Apenas o mestre pode rolar em segredo.');
  const targets = parseTargets(mutation, combatant, chosen, body);
  if (chosen.kind === 'attack' && extra.roll && !bonusFits({ dice: 1, modifier: chosen.bonus }, extra.roll)) refuse(422, BONUS_TOO_BIG);
  // A damage that does not fit even without a critical is refused before anything is spent. Whether a
  // critical's doubled dice fit is known only once the d20 is rolled: refused then, the whole attack rolls back.
  if (extra.damage && hasDamage(chosen) && !rollDamage(chosen.damage, false, () => 0, extra.damage)) refuse(422, BONUS_TOO_BIG);
  spendOnAttack(mutation, combatant, chosen.cost);

  // A monster's attack is the master's unless told otherwise, like its
  // initiative; a character's is the table's. A hidden attacker would be
  // given away by the event. A hidden target of an attack roll too; among
  // the targets of a save, a hidden one only leaves the player's copy, and
  // an area of hidden ones only is secret, so the feed filters it in SQL.
  const secret =
    (master ? ((body.secret as boolean | undefined) ?? !openToTable(combatant)) : false) ||
    row.hidden ||
    (targets.length > 0 && targets.every((target) => target.row.hidden));

  const base = {
    kind: 'roll' as const,
    rollKind: 'attack' as const,
    attackName: chosen.name,
    // As the row reads now: editing the sheet later does not rewrite the feed.
    ...(chosen.range ? { attackRange: chosen.range } : {}),
    characterName: combatant.name,
    attackerSource: sourceOf(combatant),
    ...(row.characterId ? { characterId: row.characterId } : {}),
  };

  if (chosen.kind === 'save') {
    saveAttack(mutation, combatant, chosen, targets, secret, base, extra.damage);
    return;
  }

  const [target] = targets;
  const roll = rollAttackHit(chosen.bonus, mode, Math.random, extra.roll);
  const { critical, ...result } = roll;
  const payload: RollPayload = { ...base, ...result, critical };
  if (!target) {
    payload.damageRollable = { expression: chosen.damage, damageType: chosen.damageType };
  } else {
    const hit = isHit(roll, target.ac);
    payload.target = { ...aimedAt(target), hit, ac: target.ac };
    if (hit) {
      const damage = rollDamage(chosen.damage, critical, Math.random, extra.damage);
      if (!damage) refuse(422, extra.damage ? BONUS_TOO_BIG : 'O dano deste ataque passa do limite de dados no crítico ou é inválido.');
      payload.damage = { ...damage, damageType: chosen.damageType };
    }
  }

  const event = recordAttack(mutation, payload, secret);
  if (!target || !payload.damage || payload.damage.total === 0) return;
  const pending: CombatReminder = {
    id: randomUUID(),
    kind: 'pendingDamage',
    ...underEffects(target, payload.damage.total, chosen.damageType),
    damageType: chosen.damageType,
    critical: payload.critical === true,
    attackerName: combatant.name,
    attackName: chosen.name,
    eventId: event.id,
    secret,
  };
  writeVitals(mutation, target, {}, [...target.row.reminders, pending]);
}

/**
 * A pending damage's amount under the target's effects, as a suggestion the
 * master still adjusts, with what was rolled when an effect changed it.
 */
function underEffects(target: LoadedCombatant, rolled: number, damageType: string) {
  const { amount, adjustment } = damageUnderEffects(rolled, damageType, target.effects);
  return adjustment ? { amount, rolled, adjustment } : { amount };
}

function recordAttack(mutation: Mutation, payload: RollPayload, secret: boolean) {
  const event = recordRollEvent(mutation.tx, {
    campaignId: mutation.loaded.encounter.campaignId,
    userId: mutation.viewer.userId,
    userName: mutation.userName,
    secret,
    payload,
  });
  mutation.events.push(event);
  return event;
}

/**
 * A save row: no attack roll. Its damage, if any, is rolled once; each
 * target rolls its save and keeps what it leaves: the damage whole on a
 * failure, half or none on a success. Without damage (Graxa), a failure
 * leaves the effect for the master and a success leaves nothing.
 */
function saveAttack(
  mutation: Mutation,
  combatant: LoadedCombatant,
  chosen: Extract<Attack, { kind: 'save' }>,
  targets: LoadedCombatant[],
  secret: boolean,
  base: Pick<RollPayload, 'kind' | 'rollKind' | 'attackName' | 'attackRange' | 'characterName' | 'attackerSource' | 'characterId'>,
  extra: ParsedBonus | undefined,
) {
  const save = { dc: chosen.dc, ability: chosen.saveAbility };
  let payload: RollPayload;
  if (!hasDamage(chosen)) {
    // Only the effect: nothing to roll for the attacker.
    payload = { ...base, ...noRoll(), save };
  } else {
    const damage = rollDamage(chosen.damage, false, Math.random, extra);
    if (!damage) refuse(422, 'A expressão de dano deste ataque é inválida.');
    payload = { ...base, ...damage, mode: 'normal', damage: { ...damage, damageType: chosen.damageType }, save };
  }

  const outcomes = targets.map((target) => {
    const roll = targetSave(target, chosen);
    const amount = payload.damage ? damageAfterSave(payload.damage.total, roll.success, chosen.onSave) : 0;
    return { target, roll, amount };
  });
  if (outcomes.length > 0) {
    payload.targets = outcomes.map(({ target, roll, amount }) => ({
      ...aimedAt(target),
      hit: true,
      save: roll,
      ...(payload.damage ? { damage: amount } : {}),
    }));
  }

  const event = recordAttack(mutation, payload, secret);
  for (const { target, roll, amount } of outcomes) {
    // Left on a hidden target, it would tell a player once the target shows.
    const hiddenToo = secret || target.row.hidden;
    if (!payload.damage) {
      // Passed: nothing is left on the target. Failed: the master applies the effect.
      if (roll.success) continue;
      const called: CombatReminder = {
        id: randomUUID(),
        kind: 'pendingSave',
        dc: chosen.dc,
        ability: chosen.saveAbility,
        attackerName: combatant.name,
        attackName: chosen.name,
        notes: chosen.notes,
        eventId: event.id,
        secret: hiddenToo,
        failed: true,
      };
      writeVitals(mutation, target, {}, [...target.row.reminders, called]);
      continue;
    }
    if (amount === 0) continue;
    const pending: CombatReminder = {
      id: randomUUID(),
      kind: 'pendingDamage',
      // Halved by the save first, then by a resistance (2024 order).
      ...underEffects(target, amount, chosen.damageType),
      damageType: chosen.damageType,
      critical: false,
      attackerName: combatant.name,
      attackName: chosen.name,
      save: { ...save, success: roll.success },
      eventId: event.id,
      secret: hiddenToo,
    };
    writeVitals(mutation, target, {}, [...target.row.reminders, pending]);
  }
}

/**
 * The master applies a pending damage, adjusted or not (resistance, half on a
 * save), through the same path as any damage. Consuming it and hurting
 * happen in one write.
 */
function applyPendingDamage(mutation: Mutation, combatant: LoadedCombatant, reminderId: string | undefined, body: Record<string, unknown>) {
  requireMaster(mutation.viewer);
  const reminder = findReminder(combatant, reminderId, 'pendingDamage');
  if (reminder.kind !== 'pendingDamage') refuse(404, 'Lembrete não encontrado.');
  // Unadjusted, the damage the server rolled goes in whole: the limit is for
  // what the master types, not for a roll that may exceed it.
  const amount =
    body.amount === undefined ? reminder.amount : boundedInteger(body.amount, C.hpAmount.min, C.hpAmount.max);
  if (amount === undefined) refuse(422, `A quantidade deve ser um número entre ${C.hpAmount.min} e ${C.hpAmount.max}.`);
  // The target's effects left nothing (an immunity, or a resistance halving 1):
  // the master types an amount or dismisses it.
  if (amount === 0) {
    const why = reminder.adjustment === 'immune' ? `${combatant.name} é imune a esse dano` : `O dano em ${combatant.name} ficou em 0`;
    refuse(409, `${why}. Ajuste o valor ou descarte o lembrete.`);
  }
  applyHitPoints(mutation, combatant, 'damage', amount, withoutReminder(combatant, reminder));
}

/** Any reminder may be dismissed by who acts on the combatant; a pending damage only by the master. */
function dismissReminder(mutation: Mutation, combatant: LoadedCombatant, reminderId: string | undefined) {
  const reminder = findReminder(combatant, reminderId);
  if (reminder.kind === 'pendingDamage') requireMaster(mutation.viewer);
  writeVitals(mutation, combatant, {}, withoutReminder(combatant, reminder));
}

// --- Temporary effects ------------------------------------------------------------------

/**
 * Who may take an effect off: the master, the bearer's owner, and whoever's
 * character the effect comes from.
 */
function canRemoveEffect(mutation: Mutation, bearer: LoadedCombatant, effect: CombatEffect): boolean {
  const { viewer, loaded } = mutation;
  if (viewer.role === 'master' || bearer.ownerId === viewer.userId) return true;
  const source = loaded.combatants.find((combatant) => combatant.row.id === effect.sourceCombatantId);
  return source?.ownerId === viewer.userId;
}

/**
 * Puts an effect on a combatant, replacing one of the same name. The master
 * puts any; a player, one on their own character, or one their character is
 * the source of on an ally (the cleric's Shield of Faith on the fighter).
 */
function applyEffect(mutation: Mutation, bearer: LoadedCombatant, body: Record<string, unknown>) {
  const parsed = parseEffectInput(body);
  if (!parsed.ok) refuse(422, parsed.error);
  const input = parsed.effect;
  const { viewer } = mutation;
  const source = input.sourceCombatantId === undefined ? null : findCombatant(mutation, input.sourceCombatantId);
  if (viewer.role !== 'master') {
    if (source && source.ownerId !== viewer.userId) refuse(403, 'A origem de um efeito seu é o seu personagem.');
    const ownBearer = bearer.ownerId === viewer.userId;
    if (!ownBearer && !(source && openToTable(bearer))) {
      refuse(403, 'Você põe efeitos no seu personagem, ou num aliado quando a origem é o seu personagem.');
    }
  }
  if (input.concentration && !source?.concentrating) refuse(409, `${source?.name ?? 'A origem'} não está concentrando.`);
  const effect: CombatEffect = { id: randomUUID(), ...input };
  const { effects, replaced } = setEffect(bearer.effects, effect);
  if (replaced && !canRemoveEffect(mutation, bearer, replaced)) refuse(403, `Você não pode substituir ${replaced.name}.`);
  if (!replaced && bearer.effects.length >= EFFECT_LIMITS.perCombatant) {
    refuse(409, `${bearer.name} já tem ${EFFECT_LIMITS.perCombatant} efeitos.`);
  }
  writeEffects(mutation.tx, bearer, effects, mutation.characters);
  tellEffect(mutation, bearer, 'applied', effect);
}

function removeEffect(mutation: Mutation, bearer: LoadedCombatant, effectId: string | undefined) {
  const effect = bearer.effects.find((candidate) => candidate.id === effectId);
  if (!effect) refuse(404, 'Efeito não encontrado.');
  if (!canRemoveEffect(mutation, bearer, effect)) refuse(403, 'Você só tira efeitos do seu personagem ou os que vêm dele.');
  writeEffects(mutation.tx, bearer, bearer.effects.filter((candidate) => candidate !== effect), mutation.characters);
  tellEffect(mutation, bearer, 'removed', effect);
}

function viewerOf(c: HonoContext<Context>): Viewer {
  return { role: c.var.role, userId: c.var.user.id };
}

/**
 * Every change follows the same path: read, check, apply the `shared/` rules,
 * bump `version` and write — in one SQLite transaction — then publish each
 * viewer's projection and answer with the requester's.
 */
async function mutate(
  c: HonoContext<Context>,
  run: (mutation: Mutation, body: Record<string, unknown>) => void,
  successStatus: 200 | 201 = 200,
) {
  const { db, hub } = c.var.deps;
  const viewer = viewerOf(c);
  const body = source(await c.req.json().catch(() => ({})));
  const encounterId = c.req.param('encounterId') ?? '';
  const events: SessionEvent[] = [];
  const touched = new Set<string>();
  const joined = new Set<string>();
  let shown: string[] = [];
  let waiting: Waiting[] = [];

  try {
    const loaded = db.transaction((tx) => {
      const encounter = findEncounter(tx, c.var.campaignId, encounterId);
      // A player cannot tell an encounter in preparation from a missing one.
      if (!encounter || (viewer.role !== 'master' && encounter.status === 'preparing')) refuse(404, NOT_FOUND);
      const before = loadEncounter(tx, encounter);
      // Read before the change: removing a combatant takes its token with it.
      shown = scenesOfEncounter(tx, before);
      const mutation: Mutation = { tx, loaded: before, viewer, events, characters: touched, scenes: joined, userName: c.var.user.name };
      run(mutation, body);
      // Whatever ended a concentration (a fall, the button, a removal) ends
      // the summons it held up (#114), then the effects. Their tokens were on
      // the scenes read before the change.
      const settled = settleSummons(tx, c.var.campaignId, encounter.id, actorOf(mutation), touched);
      events.push(...settled.events);
      tellEnded(mutation, settled.ended);
      tellEnded(mutation, settleEffects(tx, findEncounter(tx, c.var.campaignId, encounter.id)!, touched));
      shown = [...new Set([...shown, ...joined])];
      tx.update(encounters)
        .set({ version: sql`${encounters.version} + 1` })
        .where(eq(encounters.id, encounter.id))
        .run();
      bumpScenes(tx, shown);
      maybeCompleteTraining(tx, c.var.campaignId, viewer.userId);
      const after = loadEncounter(tx, findEncounter(tx, c.var.campaignId, encounter.id)!);
      waiting = [...turnWaiters(before, after), ...controlLost(before, after)];
      return after;
    });

    // Before the scenes go out, so they show the token back and free.
    for (const combatant of waiting) releaseTurnDrags(c.var.deps, combatant);

    for (const event of events) hub.publish(c.var.campaignId, event);
    hub.publishCombat(c.var.campaignId, (connection) => projectEncounter(loaded, connection));
    // A token reads its combatant: hidden, renamed or removed, the map changes too.
    publishScenes(c.var.deps, c.var.campaignId, shown);
    // A sheet is shared: the other encounters it is in changed too.
    publishSheetEncounters(c.var.deps, c.var.campaignId, touched, [loaded.encounter.id]);
    return c.json({ encounter: projectEncounter(loaded, viewer) }, successStatus);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    if (!error.withState) return c.json({ error: error.message }, error.status);
    const encounter = findEncounter(db, c.var.campaignId, encounterId)!;
    return c.json({ error: error.message, encounter: projectEncounter(loadEncounter(db, encounter), viewer) }, error.status);
  }
}

type Deps = Pick<Context['Variables']['deps'], 'db' | 'hub' | 'assets' | 'locks'>;

/**
 * Drops for good the reminders a sheet change made meaningless, on every
 * combatant of the character but `except`. Filtering on read is not enough:
 * concentrating again, or falling again, would bring an old one back.
 */
export function settleCharacterReminders(tx: Executor, characterId: string, except?: string) {
  const sheet = tx
    .select({ hpCurrent: characters.hpCurrent, concentrating: characters.concentrating })
    .from(characters)
    .where(eq(characters.id, characterId))
    .get();
  if (!sheet) return;
  const rows = tx
    .select({ id: combatants.id, reminders: combatants.reminders })
    .from(combatants)
    .where(eq(combatants.characterId, characterId))
    .all();
  for (const row of rows) {
    if (row.id === except) continue;
    const kept = pendingReminders(row.reminders, sheet);
    if (kept.length !== row.reminders.length) tx.update(combatants).set({ reminders: kept }).where(eq(combatants.id, row.id)).run();
  }
}

/** The encounters not yet ended that a character takes part in. */
function openEncountersOf(tx: Executor, campaignId: string, characterId: string): string[] {
  return tx
    .select({ id: encounters.id })
    .from(encounters)
    .innerJoin(combatants, eq(combatants.encounterId, encounters.id))
    .where(
      and(
        eq(encounters.campaignId, campaignId),
        ne(encounters.status, 'ended'),
        eq(combatants.characterId, characterId),
      ),
    )
    .all()
    .map(({ id }) => id);
}

/**
 * For a change to a sheet: the open encounters the character is in, but
 * `except`, which the change already published.
 */
export function publishCharacterEncounters(deps: Deps, campaignId: string, characterId: string, except?: string) {
  publishSheetEncounters(deps, campaignId, [characterId], except === undefined ? [] : [except]);
}

/**
 * For a change to several sheets: each open encounter any of them is in,
 * once, but those in `except`, which the change already published.
 */
export function publishSheetEncounters(deps: Deps, campaignId: string, characterIds: Iterable<string>, except: Iterable<string> = []) {
  const { db, hub } = deps;
  const skipped = new Set(except);
  const ids = new Set([...characterIds].flatMap((characterId) => openEncountersOf(db, campaignId, characterId)));
  for (const id of ids) {
    if (skipped.has(id)) continue;
    const loaded = db.transaction((tx) => {
      tx.update(encounters).set({ version: sql`${encounters.version} + 1` }).where(eq(encounters.id, id)).run();
      return loadEncounter(tx, findEncounter(tx, campaignId, id)!);
    });
    hub.publishCombat(campaignId, (viewer) => projectEncounter(loaded, viewer));
  }
}

/**
 * Deletes a character that may be fighting. The cascade takes its combatants
 * away, so first the turn passes on in every open encounter it was in, as if
 * the master had removed it, and those encounters reach every connection.
 */
export function deleteCharacter(deps: Deps, campaignId: string, characterId: string, actor: Actor) {
  const { db, hub } = deps;
  let shown: string[] = [];
  let ids: string[] = [];
  const touched = new Set<string>();
  let events: SessionEvent[] = [];
  const changed = db.transaction((tx) => {
    const ended: EndedEffect[] = [];
    // Its token goes with it.
    shown = scenesShowing(tx, { characterId });
    ids = openEncountersOf(tx, campaignId, characterId);
    const summoned: SessionEvent[] = [];
    for (const id of ids) {
      const loaded = loadEncounter(tx, findEncounter(tx, campaignId, id)!);
      const combatant = loaded.combatants.find((candidate) => candidate.row.characterId === characterId)!;
      ended.push(...handOffTurn(tx, loaded, combatant.row.id, touched));
      // Its summons keep the count they acted on (#114), or they would drop out of the queue.
      releaseSummons(tx, loaded, combatant.row.id);
      tx.update(encounters).set({ version: sql`${encounters.version} + 1` }).where(eq(encounters.id, id)).run();
    }
    tx.delete(characters).where(and(eq(characters.id, characterId), eq(characters.campaignId, campaignId))).run();
    // What its concentration held up on the others ends with it, as with any
    // removal: its summons first (#114), then the effects.
    for (const id of ids) {
      const settled = settleSummons(tx, campaignId, id, actor, touched);
      summoned.push(...settled.events);
      ended.push(...settled.ended);
      shown = [...new Set([...shown, ...settled.scenes])];
      ended.push(...settleEffects(tx, findEncounter(tx, campaignId, id)!, touched));
    }
    bumpScenes(tx, shown);
    touched.delete(characterId);
    events = [...summoned, ...recordEndedEffects(tx, campaignId, actor, ended)];
    return ids.map((id) => loadEncounter(tx, findEncounter(tx, campaignId, id)!));
  });
  for (const event of events) hub.publish(campaignId, event);
  for (const loaded of changed) hub.publishCombat(campaignId, (viewer) => projectEncounter(loaded, viewer));
  publishSheetEncounters(deps, campaignId, touched, ids);
  publishScenes(deps, campaignId, shown);
}

/** For a change to a sheet: the scenes where the character's token shows its name, size and avatar. */
export function publishCharacterScenes(deps: Deps, campaignId: string, characterId: string) {
  const shown = deps.db.transaction((tx) => {
    const ids = scenesShowing(tx, { characterId });
    bumpScenes(tx, ids);
    return ids;
  });
  publishScenes(deps, campaignId, shown);
}

/**
 * Encounters of a campaign. The master prepares and runs them; a player sees
 * only the active and the ended ones, through the same projection the socket
 * uses. Non-members get 404 from `requireCampaignRole`.
 */
/**
 * A player left or was removed from the campaign: the creatures they
 * controlled in the open encounters go back to the master (#114). An ended
 * encounter is history and keeps them as they were.
 */
export function releaseControl(deps: Deps, campaignId: string, userId: string) {
  let released: string[] = [];
  let shown: string[] = [];
  const changed = deps.db.transaction((tx) => {
    released = tx
      .select({ id: combatants.id })
      .from(combatants)
      .innerJoin(encounters, eq(encounters.id, combatants.encounterId))
      .where(and(eq(encounters.campaignId, campaignId), ne(encounters.status, 'ended'), eq(combatants.controllerId, userId)))
      .all()
      .map(({ id }) => id);
    const ids = [
      ...new Set(
        tx
          .select({ id: encounters.id })
          .from(combatants)
          .innerJoin(encounters, eq(encounters.id, combatants.encounterId))
          .where(and(eq(encounters.campaignId, campaignId), ne(encounters.status, 'ended'), eq(combatants.controllerId, userId)))
          .all()
          .map(({ id }) => id),
      ),
    ];
    if (ids.length === 0) return [];
    tx.update(combatants)
      .set({ controllerId: null })
      .where(and(eq(combatants.controllerId, userId), inArray(combatants.encounterId, ids)))
      .run();
    tx.update(encounters)
      .set({ version: sql`${encounters.version} + 1` })
      .where(inArray(encounters.id, ids))
      .run();
    // Their tokens are the master's now: the map changes too.
    shown = scenesShowing(tx, { combatantIds: released });
    bumpScenes(tx, shown);
    return ids.map((id) => loadEncounter(tx, findEncounter(tx, campaignId, id)!));
  });
  for (const id of released) releaseTurnDrags(deps, { id, characterId: null });
  for (const loaded of changed) deps.hub.publishCombat(campaignId, (viewer) => projectEncounter(loaded, viewer));
  publishScenes(deps, campaignId, shown);
}

export function encounterRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth, requireCampaignRole());

  routes.get('/', (c) => {
    const { db } = c.var.deps;
    const conditions = [eq(encounters.campaignId, c.var.campaignId)];
    if (c.var.role !== 'master') conditions.push(ne(encounters.status, 'preparing'));
    const rows = db
      .select({
        id: encounters.id,
        name: encounters.name,
        status: encounters.status,
        round: encounters.round,
        createdAt: encounters.createdAt,
        endedAt: encounters.endedAt,
        // A player's count leaves the hidden combatants out.
        combatantCount:
          c.var.role === 'master'
            ? sql<number>`(select count(*) from ${combatants} where ${combatants.encounterId} = ${encounters.id})`.mapWith(Number)
            : sql<number>`(select count(*) from ${combatants} where ${combatants.encounterId} = ${encounters.id} and ${combatants.hidden} = 0)`.mapWith(Number),
      })
      .from(encounters)
      .where(and(...conditions))
      .orderBy(desc(encounters.createdAt), desc(sql`${encounters}.rowid`))
      .all();
    const list: EncounterListItem[] = rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      endedAt: row.endedAt?.toISOString() ?? null,
    }));
    return c.json({ encounters: list });
  });

  routes.post('/', async (c) => {
    if (c.var.role !== 'master') return c.json({ error: MASTER_ONLY }, 403);
    const { db } = c.var.deps;
    const body = source(await c.req.json().catch(() => ({})));
    const name = shortText(body.name, E.name);
    if (!name) return c.json({ error: `Dê um nome ao encontro, com até ${E.name} caracteres.` }, 422);
    const row = db.insert(encounters).values({ id: randomUUID(), campaignId: c.var.campaignId, name }).returning().get();
    return c.json({ encounter: projectEncounter(loadEncounter(db, row), viewerOf(c)) }, 201);
  });

  routes.get('/:encounterId', (c) => {
    const { db } = c.var.deps;
    const encounter = findEncounter(db, c.var.campaignId, c.req.param('encounterId'));
    const view = encounter ? projectEncounter(loadEncounter(db, encounter), viewerOf(c)) : null;
    if (!view) return c.json({ error: NOT_FOUND }, 404);
    return c.json({ encounter: view });
  });

  routes.patch('/:encounterId', (c) =>
    mutate(c, (mutation, body) => {
      requireMaster(mutation.viewer);
      requireOpen(mutation.loaded.encounter);
      const name = shortText(body.name, E.name);
      if (!name) refuse(422, `Dê um nome ao encontro, com até ${E.name} caracteres.`);
      setEncounter(mutation, { name });
    }),
  );

  routes.delete('/:encounterId', (c) => {
    const { db } = c.var.deps;
    const encounter = findEncounter(db, c.var.campaignId, c.req.param('encounterId'));
    if (!encounter || (c.var.role !== 'master' && encounter.status === 'preparing')) {
      return c.json({ error: NOT_FOUND }, 404);
    }
    if (c.var.role !== 'master') return c.json({ error: MASTER_ONLY }, 403);
    if (encounter.status === 'active') return c.json({ error: 'Encerre o combate antes de excluí-lo.' }, 409);
    const shown = db.transaction((tx) => {
      // Read before the delete, which takes the combatants and their tokens.
      const combatantIds = tx.select({ id: combatants.id }).from(combatants).where(eq(combatants.encounterId, encounter.id)).all();
      const ids = scenesShowing(tx, { combatantIds: combatantIds.map(({ id }) => id) });
      tx.delete(encounters).where(eq(encounters.id, encounter.id)).run();
      bumpScenes(tx, ids);
      return ids;
    });
    publishScenes(c.var.deps, c.var.campaignId, shown);
    // Whoever has it open must learn it is gone; one in preparation was never a player's.
    c.var.deps.hub.publishCombatDeleted(
      c.var.campaignId,
      encounter.id,
      (viewer) => viewer.role === 'master' || encounter.status !== 'preparing',
    );
    return c.body(null, 204);
  });

  routes.post('/:encounterId/start', (c) => mutate(c, startEncounter));
  routes.post('/:encounterId/end', (c) => mutate(c, endEncounter));
  routes.post('/:encounterId/turn', (c) => mutate(c, changeTurn));

  // Rolls every monster still without initiative; the characters are their players'.
  routes.post('/:encounterId/initiative', (c) =>
    mutate(c, (mutation, body) => {
      requireMaster(mutation.viewer);
      requireOpen(mutation.loaded.encounter);
      if (body.secret !== undefined && typeof body.secret !== 'boolean') refuse(422, 'Valor inválido para "secreta".');
      const secret = (body.secret as boolean | undefined) ?? true;
      // A creature a player controls is theirs to roll, like a character; one
      // acting with its summoner waits on the summoner.
      const pending = missingInitiative(mutation.loaded).filter((combatant) => !openToTable(combatant));
      if (pending.length === 0) refuse(409, 'Todas as criaturas já têm iniciativa.');
      for (const combatant of pending) rollInitiative(mutation, combatant, { mode: 'normal', secret });
    }),
  );

  routes.put('/:encounterId/tie-order', (c) =>
    mutate(c, (mutation, body) => {
      requireMaster(mutation.viewer);
      requireOpen(mutation.loaded.encounter);
      setTieOrder(mutation, body);
    }),
  );

  routes.post('/:encounterId/combatants', (c) =>
    mutate(
      c,
      (mutation, body) => {
        // A player adds only a summon of their own, which addSummon checks.
        if (body.source !== 'summon') requireMaster(mutation.viewer);
        requireOpen(mutation.loaded.encounter);
        addCombatants(mutation, body);
      },
      201,
    ),
  );

  routes.patch('/:encounterId/combatants/:combatantId', (c) =>
    mutate(c, (mutation, body) => {
      const combatant = findCombatant(mutation, c.req.param('combatantId'));
      requireEditor(mutation, combatant, body);
      requireOpen(mutation.loaded.encounter);
      editCombatant(mutation, combatant, body);
    }),
  );

  routes.delete('/:encounterId/combatants/:combatantId', (c) =>
    mutate(c, (mutation) => {
      const combatant = findCombatant(mutation, c.req.param('combatantId'));
      requireRemover(mutation, combatant);
      requireOpen(mutation.loaded.encounter);
      removeCombatant(mutation, combatant);
    }),
  );

  routes.post('/:encounterId/combatants/:combatantId/initiative', (c) =>
    mutate(c, (mutation, body) => {
      const combatant = findCombatant(mutation, c.req.param('combatantId'));
      requireOpen(mutation.loaded.encounter);
      setInitiative(mutation, combatant, body);
    }),
  );

  /**
   * What happens to one combatant during the fight: the master acts on any of
   * them, a player only on their own character, and only while it runs.
   */
  const duringFight = (
    c: HonoContext<Context>,
    act: (mutation: Mutation, combatant: LoadedCombatant, body: Record<string, unknown>) => void,
  ) =>
    mutate(c, (mutation, body) => {
      const combatant = findCombatant(mutation, c.req.param('combatantId') ?? '');
      requireOwnOrMaster(mutation, combatant);
      requireActive(mutation.loaded.encounter);
      act(mutation, combatant, body);
    });

  const combatant = '/:encounterId/combatants/:combatantId';
  routes.post(`${combatant}/hp`, (c) => duringFight(c, changeHitPoints));
  routes.put(`${combatant}/conditions/:condition`, (c) =>
    duringFight(c, (mutation, target, body) => applyCondition(mutation, target, parseCondition(c.req.param('condition'), body))),
  );
  routes.delete(`${combatant}/conditions/:condition`, (c) =>
    duringFight(c, (mutation, target) => dropCondition(mutation, target, c.req.param('condition'))),
  );
  routes.put(`${combatant}/concentration`, (c) => duringFight(c, setConcentration));
  routes.post(`${combatant}/death-save`, (c) => duringFight(c, deathSave));
  routes.post(`${combatant}/concentration-save`, (c) => duringFight(c, concentrationSave));
  routes.delete(`${combatant}/reminders/:reminderId`, (c) =>
    duringFight(c, (mutation, target) => dismissReminder(mutation, target, c.req.param('reminderId'))),
  );
  routes.post(`${combatant}/reminders/:reminderId/apply`, (c) =>
    duringFight(c, (mutation, target, body) => applyPendingDamage(mutation, target, c.req.param('reminderId'), body)),
  );
  routes.post(`${combatant}/attack`, (c) => duringFight(c, attack));
  routes.post(`${combatant}/economy`, (c) => duringFight(c, changeEconomy));

  /** Effects: who may act depends on the bearer and the source, so each handler checks. */
  const onEffects = (
    c: HonoContext<Context>,
    act: (mutation: Mutation, bearer: LoadedCombatant, body: Record<string, unknown>) => void,
  ) =>
    mutate(c, (mutation, body) => {
      const bearer = findCombatant(mutation, c.req.param('combatantId') ?? '');
      requireActive(mutation.loaded.encounter);
      act(mutation, bearer, body);
    });
  routes.post(`${combatant}/effects`, (c) => onEffects(c, applyEffect));
  routes.delete(`${combatant}/effects/:effectId`, (c) =>
    onEffects(c, (mutation, bearer) => removeEffect(mutation, bearer, c.req.param('effectId'))),
  );

  return routes;
}
