import { randomUUID } from 'node:crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { assets, campaignMembers, campaigns, characters, users, type CharacterRow, type Db } from '@quest-fast/db';
import {
  ABILITIES,
  CHARACTER_LIMITS as L,
  TURN_LIMITS,
  isAttacksPerAction,
  COINS,
  SPELL_SLOT_CAPS,
  abilityModifier,
  applyCoinDelta,
  coinChangeMessage,
  consumePendingMilestones,
  emptyCoins,
  parseCoinDelta,
  emptySpellSlots,
  fitStateToSheet,
  initiative,
  isAbility,
  isActiveCondition,
  isArmorTraining,
  isHitDie,
  isRollMode,
  isSize,
  isSkill,
  isSpeed,
  keepsConcentration,
  castSpell,
  type CastChoice,
  type CombatSessionEvent,
  type SpellCastSessionEvent,
  BONUS_TOO_BIG,
  bonusFits,
  readRollBonus,
  rollAttackHit,
  rollTest,
  type ParsedBonus,
  rollDamage,
  hasDamage,
  noRoll,
  saveBonus,
  skillAbility,
  skillBonus,
  spellAttackBonus,
  type Ability,
  type ActiveCondition,
  type MyCharacter,
  type ArmorTraining,
  storedAttack,
  type Attack,
  type CharacterSheet,
  type CharacterSummary,
  type CoinDelta,
  type Coins,
  type DeathSaves,
  type HitDie,
  type LinkedRollRequest,
  type RollMode,
  type RollPayload,
  type Size,
  type Skill,
  type Spell,
} from '@quest-fast/shared';
import type { AssetStore } from '../assets/store.ts';
import type { Context } from '../context.ts';
import { requireAuth, requireCampaignRole } from '../middleware.ts';
import { recordRollEvent, recordSpellCastEvent } from '../events/feed.ts';
import { hpMaxBonusOf } from '../combat/effects.ts';
import { settleCharacterConcentration } from '../combat/leave.ts';
import { bumpScenes, publishScenes } from '../scenes/store.ts';
import { deleteCharacter, publishCharacterEncounters, publishCharacterScenes, publishSheetEncounters, settleCharacterReminders, spendSheetAttack } from '../combat/routes.ts';
import { boundedInteger, fail, isInputError, parseAttack, shortText, withInput } from '../validation.ts';

function uniqueStrings<T>(values: T[]): T[] {
  return [...new Set(values)];
}

/** Absent stays absent (a default on create, the stored value on edit). */
function optionalText(value: unknown, limit: number, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > limit) fail(`${label} deve ter até ${limit} caracteres.`);
  return value.trim();
}

function optionalInteger(value: unknown, min: number, max: number, message: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = boundedInteger(value, min, max);
  if (parsed === undefined) fail(message);
  return parsed;
}

function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') fail(`${label} inválido.`);
  return value;
}

/** A list of free lines: refusing beats silently dropping text on save. */
function optionalTextList(value: unknown, label: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > L.listItems) fail(`Limite de ${L.listItems} ${label}.`);
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length > L.listItem) {
      fail(`Cada item de ${label} deve ter até ${L.listItem} caracteres.`);
    }
    if (item.length > 0) items.push(item);
  }
  return uniqueStrings(items);
}

function parseSpell(value: unknown): Spell {
  if (typeof value !== 'object' || value === null) fail('Magia inválida.');
  const spell = value as Record<string, unknown>;
  const level = boundedInteger(spell.level, 0, 9);
  const name = shortText(spell.name, L.spellName);
  if (level === undefined || !name) fail('Cada magia precisa de nome e de círculo entre 0 (truque) e 9.');
  return {
    level,
    name,
    castingTime: optionalText(spell.castingTime, L.spellShortText, 'O tempo de conjuração') ?? '',
    range: optionalText(spell.range, L.spellShortText, 'O alcance') ?? '',
    concentration: optionalBoolean(spell.concentration, 'Concentração') ?? false,
    ritual: optionalBoolean(spell.ritual, 'Ritual') ?? false,
    material: optionalBoolean(spell.material, 'Material') ?? false,
    notes: optionalText(spell.notes, L.spellNotes, 'As notas da magia') ?? '',
  };
}

function parseCoins(value: unknown): Coins | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null) fail('Moedas inválidas.');
  const source = value as Record<string, unknown>;
  const coins = emptyCoins();
  for (const coin of COINS) {
    const amount = source[coin] === undefined ? 0 : boundedInteger(source[coin], 0, L.coins);
    if (amount === undefined) fail(`Moedas devem ser números entre 0 e ${L.coins}.`);
    coins[coin] = amount;
  }
  return coins;
}

function parseCoinsDelta(source: Record<string, unknown>): CoinDelta | undefined {
  if (source.coinsDelta === undefined) return undefined;
  if (source.coins !== undefined) fail('Envie moedas ou a mudança de moedas, não as duas.');
  const parsed = parseCoinDelta(source.coinsDelta);
  if ('error' in parsed) fail(parsed.error);
  return parsed.delta;
}

/** Everything the official sheet added, with the default of a new sheet. */
type OfficialFields = {
  subclass: string;
  background: string;
  alignment: string;
  experience: number;
  size: Size;
  shield: boolean;
  speed: number;
  attacksPerAction: number | null;
  hitDie: HitDie;
  initiativeBonus: number;
  passivePerceptionBonus: number;
  expertise: Skill[];
  armorTraining: ArmorTraining[];
  weaponProficiencies: string;
  toolProficiencies: string;
  speciesTraits: string[];
  feats: string[];
  spellcastingAbility: Ability | null;
  spellBonus: number;
  spellSlotTotals: number[];
  spells: Spell[];
  appearance: string;
  languages: string;
  equipment: string;
  attunedItems: string[];
  coins: Coins;
};

function officialDefaults(): OfficialFields {
  return {
    subclass: '',
    background: '',
    alignment: '',
    experience: 0,
    size: 'medium',
    shield: false,
    speed: 9,
    attacksPerAction: null,
    hitDie: 8,
    initiativeBonus: 0,
    passivePerceptionBonus: 0,
    expertise: [],
    armorTraining: [],
    weaponProficiencies: '',
    toolProficiencies: '',
    speciesTraits: [],
    feats: [],
    spellcastingAbility: null,
    spellBonus: 0,
    spellSlotTotals: SPELL_SLOT_CAPS.map(() => 0),
    spells: [],
    appearance: '',
    languages: '',
    equipment: '',
    attunedItems: [],
    coins: emptyCoins(),
  };
}

function officialFromSheet(sheet: CharacterSheet): OfficialFields {
  return {
    subclass: sheet.subclass,
    background: sheet.background,
    alignment: sheet.alignment,
    experience: sheet.experience,
    size: sheet.size,
    shield: sheet.shield,
    speed: sheet.speed,
    attacksPerAction: sheet.attacksPerAction,
    hitDie: sheet.hitDie,
    initiativeBonus: sheet.initiativeBonus,
    passivePerceptionBonus: sheet.passivePerceptionBonus,
    expertise: sheet.expertise,
    armorTraining: sheet.armorTraining,
    weaponProficiencies: sheet.weaponProficiencies,
    toolProficiencies: sheet.toolProficiencies,
    speciesTraits: sheet.speciesTraits,
    feats: sheet.feats,
    spellcastingAbility: sheet.spellcastingAbility,
    spellBonus: sheet.spellBonus,
    spellSlotTotals: sheet.spellSlots.map((slot) => slot.total),
    spells: sheet.spells,
    appearance: sheet.appearance,
    languages: sheet.languages,
    equipment: sheet.equipment,
    attunedItems: sheet.attunedItems,
    coins: sheet.coins,
  };
}

type CoreFields = {
  name: string;
  race: string;
  class: string;
  level: number;
  abilityScores: Record<Ability, number>;
  hp: number;
  ac: number;
  skills: Skill[];
  saves: Ability[];
  attacks: Attack[];
  features: string[];
  description: string;
  avatarAssetId: string | null;
};

type ParsedSheet = { core: CoreFields; official: Partial<OfficialFields>; coinsDelta?: CoinDelta };

function parseOfficial(source: Record<string, unknown>): Partial<OfficialFields> {
  const official: Partial<OfficialFields> = {
    subclass: optionalText(source.subclass, L.shortText, 'A subclasse'),
    background: optionalText(source.background, L.shortText, 'O antecedente'),
    alignment: optionalText(source.alignment, L.shortText, 'O alinhamento'),
    experience: optionalInteger(source.experience, L.experience.min, L.experience.max, `XP deve ser um número entre ${L.experience.min} e ${L.experience.max}.`),
    shield: optionalBoolean(source.shield, 'Escudo'),
    initiativeBonus: optionalInteger(source.initiativeBonus, L.adjustment.min, L.adjustment.max, 'Ajuste de iniciativa inválido.'),
    passivePerceptionBonus: optionalInteger(source.passivePerceptionBonus, L.adjustment.min, L.adjustment.max, 'Ajuste de percepção passiva inválido.'),
    weaponProficiencies: optionalText(source.weaponProficiencies, L.proficiencyText, 'O treinamento em armas'),
    toolProficiencies: optionalText(source.toolProficiencies, L.proficiencyText, 'O treinamento em ferramentas'),
    speciesTraits: optionalTextList(source.speciesTraits, 'traços de espécie'),
    feats: optionalTextList(source.feats, 'talentos'),
    spellBonus: optionalInteger(source.spellBonus, L.adjustment.min, L.adjustment.max, 'Ajuste de conjuração inválido.'),
    appearance: optionalText(source.appearance, L.appearance, 'A aparência'),
    languages: optionalText(source.languages, L.languages, 'Os idiomas'),
    equipment: optionalText(source.equipment, L.equipment, 'O equipamento'),
    coins: parseCoins(source.coins),
  };

  if (source.size !== undefined) {
    if (!isSize(source.size)) fail('Tamanho inválido.');
    official.size = source.size;
  }
  if (source.speed !== undefined) {
    if (!isSpeed(source.speed)) fail(`Deslocamento deve estar entre ${L.speed.min} e ${L.speed.max} metros.`);
    official.speed = source.speed;
  }
  if (source.attacksPerAction !== undefined) {
    // Null gives the count back to the class and level.
    if (source.attacksPerAction !== null && !isAttacksPerAction(source.attacksPerAction)) {
      fail(`Ataques por ação deve ser um número entre ${TURN_LIMITS.attacksPerAction.min} e ${TURN_LIMITS.attacksPerAction.max}.`);
    }
    official.attacksPerAction = source.attacksPerAction;
  }
  if (source.hitDie !== undefined) {
    if (!isHitDie(source.hitDie)) fail('Dado de vida deve ser d6, d8, d10 ou d12.');
    official.hitDie = source.hitDie;
  }
  if (source.expertise !== undefined) {
    if (!Array.isArray(source.expertise) || source.expertise.some((skill) => !isSkill(skill))) {
      fail('Especialização inválida.');
    }
    official.expertise = uniqueStrings(source.expertise as Skill[]);
  }
  if (source.armorTraining !== undefined) {
    if (!Array.isArray(source.armorTraining) || source.armorTraining.some((kind) => !isArmorTraining(kind))) {
      fail('Treinamento em armaduras inválido.');
    }
    official.armorTraining = uniqueStrings(source.armorTraining as ArmorTraining[]);
  }
  if (source.spellcastingAbility !== undefined) {
    if (source.spellcastingAbility !== null && !isAbility(source.spellcastingAbility)) {
      fail('Atributo de conjuração inválido.');
    }
    official.spellcastingAbility = source.spellcastingAbility;
  }
  if (source.spellSlotTotals !== undefined) {
    const totals = source.spellSlotTotals;
    if (
      !Array.isArray(totals) ||
      totals.length !== SPELL_SLOT_CAPS.length ||
      totals.some((total, circle) => boundedInteger(total, 0, SPELL_SLOT_CAPS[circle] ?? 0) === undefined)
    ) {
      fail('Cada círculo aceita de 0 até o número de espaços da ficha.');
    }
    official.spellSlotTotals = totals as number[];
  }
  if (source.spells !== undefined) {
    if (!Array.isArray(source.spells) || source.spells.length > L.spells) fail(`Limite de ${L.spells} magias.`);
    official.spells = source.spells.map(parseSpell);
  }
  if (source.attunedItems !== undefined) {
    const items = source.attunedItems;
    if (!Array.isArray(items) || items.length > L.attunedItems) {
      fail(`Um personagem se sintoniza com até ${L.attunedItems} itens.`);
    }
    official.attunedItems = items.map((item) => {
      const name = shortText(item, L.attunedItem);
      if (!name) fail(`Cada item sintonizado precisa de nome com até ${L.attunedItem} caracteres.`);
      return name;
    });
  }

  // Undefined keys are "not sent", so they must not overwrite anything.
  return Object.fromEntries(Object.entries(official).filter(([, value]) => value !== undefined));
}

/** Validates the whole sheet. Editing uses the same shape, so one parser. */
function parseCharacterInput(body: unknown): ParsedSheet {
  const source = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const name = shortText(source.name, L.name);
  if (!name) fail(`Informe um nome de até ${L.name} caracteres.`);

  const race = shortText(source.race, L.shortText);
  const className = shortText(source.class, L.shortText);
  if (!race || !className) fail(`Espécie e classe são obrigatórias (até ${L.shortText} caracteres).`);

  const level = boundedInteger(source.level, L.level.min, L.level.max);
  if (!level) fail(`Nível deve ser um número entre ${L.level.min} e ${L.level.max}.`);

  const rawScores = source.abilityScores;
  if (typeof rawScores !== 'object' || rawScores === null) fail('Informe os seis atributos.');
  const scores = rawScores as Record<string, unknown>;
  const abilityScores = {} as Record<Ability, number>;
  for (const ability of ABILITIES) {
    const value = boundedInteger(scores[ability], L.abilityScore.min, L.abilityScore.max);
    if (!value) fail(`Atributos devem ser números entre ${L.abilityScore.min} e ${L.abilityScore.max}.`);
    abilityScores[ability] = value;
  }

  const hp = boundedInteger(source.hp, L.hp.min, L.hp.max);
  const ac = boundedInteger(source.ac, L.ac.min, L.ac.max);
  if (!hp || ac === undefined) fail('HP e CA devem ser números dentro dos limites.');

  const skillsInput = Array.isArray(source.skills) ? source.skills : [];
  if (skillsInput.some((skill) => !isSkill(skill))) fail('Perícia inválida.');
  const skills = uniqueStrings(skillsInput as Skill[]);

  const savesInput = Array.isArray(source.saves) ? source.saves : [];
  if (savesInput.some((ability) => !isAbility(ability))) fail('Teste de resistência inválido.');
  const saves = uniqueStrings(savesInput as Ability[]);

  const attacksInput = Array.isArray(source.attacks) ? source.attacks : [];
  if (attacksInput.length > L.attacks) fail(`Limite de ${L.attacks} ataques.`);
  const attacks = attacksInput.map((raw) => {
    const attack = parseAttack(raw);
    if (!attack) fail('Ataque inválido: nome, dano (expressão como 1d8+3) e bônus de ataque ou CD com o atributo da resistência.');
    return attack;
  });

  const featuresInput = Array.isArray(source.features) ? source.features : [];
  if (featuresInput.length > L.listItems) fail(`Limite de ${L.listItems} características.`);
  const features: string[] = [];
  for (const feature of featuresInput) {
    // Refusing beats silently dropping: the master must not lose text on save.
    if (typeof feature !== 'string' || feature.length > L.listItem) {
      fail(`Cada característica deve ter até ${L.listItem} caracteres.`);
    }
    if (feature.length > 0) features.push(feature);
  }

  const description = typeof source.description === 'string' ? source.description : '';
  if (description.length > L.description) fail(`A descrição deve ter até ${L.description} caracteres.`);
  const avatarAssetId =
    typeof source.avatarAssetId === 'string' && source.avatarAssetId.length > 0 ? source.avatarAssetId : null;

  return {
    core: {
      name,
      race,
      class: className,
      level,
      abilityScores,
      hp,
      ac,
      skills,
      saves,
      attacks,
      features: uniqueStrings(features),
      description,
      avatarAssetId,
    },
    official: parseOfficial(source),
    coinsDelta: parseCoinsDelta(source),
  };
}

/** Expertise is a subset of proficiency; an edit that drops a skill drops its expertise. */
function checkExpertise(official: OfficialFields, skills: Skill[], sent: boolean): OfficialFields {
  const proficient = new Set(skills);
  if (sent && official.expertise.some((skill) => !proficient.has(skill))) {
    fail('Especialização exige proficiência na perícia.');
  }
  return { ...official, expertise: official.expertise.filter((skill) => proficient.has(skill)) };
}

/** Splits the editor's slot totals from the columns stored as they are. */
function officialColumns({ spellSlotTotals: _totals, ...columns }: OfficialFields) {
  return columns;
}

function avatarUrl(store: AssetStore, path: string | null): string | null {
  return path ? store.urlFor(path) : null;
}

function toSummary(row: {
  id: string;
  name: string;
  race: string;
  class: string;
  level: number;
  experience: number;
  pendingMilestones: number;
  hp: number;
  hpCurrent: number;
  hpTemp: number;
  ac: number;
  active: boolean;
  ownerId: string;
  ownerName: string;
  avatarPath: string | null;
}, store: AssetStore): CharacterSummary {
  return {
    id: row.id,
    name: row.name,
    race: row.race,
    class: row.class,
    level: row.level,
    experience: row.experience,
    pendingMilestones: row.pendingMilestones,
    ownerId: row.ownerId,
    ownerName: row.ownerName,
    avatarUrl: avatarUrl(store, row.avatarPath),
    hp: row.hp,
    hpCurrent: row.hpCurrent,
    hpTemp: row.hpTemp,
    ac: row.ac,
    active: row.active,
  };
}

function characterSelect(db: Pick<Db, 'select'>, campaignId: string, characterId: string) {
  return db
    .select({ character: characters, ownerName: users.name, avatarPath: assets.path })
    .from(characters)
    .innerJoin(users, eq(users.id, characters.ownerId))
    .leftJoin(assets, eq(assets.id, characters.avatarAssetId))
    .where(and(eq(characters.id, characterId), eq(characters.campaignId, campaignId)))
    .get();
}

type SelectedCharacter = { character: CharacterRow; ownerName: string; avatarPath: string | null };

/** Rows stored before a field existed read as that field's default. */
function toSheet({ character: row, ownerName, avatarPath }: SelectedCharacter, store: AssetStore): CharacterSheet {
  const { createdAt: _created, updatedAt: _updated, spellSlots, attacks, ...fields } = row;
  return {
    ...fields,
    ownerName,
    attacks: attacks.map(storedAttack),
    spellSlots: emptySpellSlots().map((empty, circle) => spellSlots[circle] ?? empty),
    avatarUrl: avatarUrl(store, avatarPath),
  };
}

function checkAvatar(db: Pick<Db, 'select'>, campaignId: string, avatarAssetId: string | null) {
  if (!avatarAssetId) return;
  const avatar = db.select().from(assets).where(eq(assets.id, avatarAssetId)).get();
  if (!avatar || avatar.campaignId !== campaignId) fail('Imagem de avatar inválida.');
}

function parseDeathSaves(value: unknown): DeathSaves | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null) fail('Salvaguardas contra a morte inválidas.');
  const source = value as Record<string, unknown>;
  const successes = boundedInteger(source.successes, 0, L.deathSaves);
  const failures = boundedInteger(source.failures, 0, L.deathSaves);
  if (successes === undefined || failures === undefined) {
    fail(`Sucessos e falhas contra a morte vão de 0 a ${L.deathSaves}.`);
  }
  return { successes, failures };
}

/**
 * The whole list of conditions, each once. Durations count rounds of a fight,
 * so the sheet sets none and keeps the one a fight already gave.
 */
function parseConditions(value: unknown, stored: readonly ActiveCondition[]): ActiveCondition[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every(isActiveCondition)) fail('Condições inválidas.');
  if (new Set(value.map(({ condition }) => condition)).size !== value.length) fail('Cada condição aparece uma vez só.');
  return value.map(({ condition, level }) => {
    const roundsLeft = stored.find((active) => active.condition === condition)?.roundsLeft;
    return { condition, ...(level === undefined ? {} : { level }), ...(roundsLeft === undefined ? {} : { roundsLeft }) };
  });
}

/**
 * The session state, bounded by the sheet it belongs to. `hpMax` is the
 * sheet's under the running fight's effects (Aid).
 */
function parseStateInput(body: unknown, sheet: CharacterSheet, hpMax = sheet.hp) {
  const source = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  let coins = parseCoins(source.coins);
  if (source.coinsDelta !== undefined) {
    if (source.coins !== undefined) fail('Envie moedas ou a mudança de moedas, não as duas.');
    const parsed = parseCoinDelta(source.coinsDelta);
    if ('error' in parsed) fail(parsed.error);
    const applied = applyCoinDelta(sheet.coins, parsed.delta);
    if ('error' in applied) fail(coinChangeMessage(applied.error));
    coins = applied.coins;
  }
  const state = {
    hpCurrent: optionalInteger(source.hpCurrent, 0, hpMax, 'PV atual deve estar entre 0 e o PV máximo.'),
    hpTemp: optionalInteger(source.hpTemp, L.hpTemp.min, L.hpTemp.max, `PV temporários devem estar entre ${L.hpTemp.min} e ${L.hpTemp.max}.`),
    hitDiceSpent: optionalInteger(source.hitDiceSpent, 0, sheet.level, 'Dados de vida gastos devem estar entre 0 e o nível.'),
    deathSaves: parseDeathSaves(source.deathSaves),
    heroicInspiration: optionalBoolean(source.heroicInspiration, 'Inspiração heroica'),
    coins,
    spellSlots: undefined as CharacterSheet['spellSlots'] | undefined,
    conditions: parseConditions(source.conditions, sheet.conditions),
    concentrating: optionalBoolean(source.concentrating, 'Concentração'),
  };
  // Back on their feet, a character starts the death saves over.
  if (state.hpCurrent !== undefined && state.hpCurrent > 0 && sheet.hpCurrent === 0 && state.deathSaves === undefined) {
    state.deathSaves = { successes: 0, failures: 0 };
  }
  // Down at 0, a character is unconscious: the fall ends the concentration and none starts.
  const hpCurrent = state.hpCurrent ?? sheet.hpCurrent;
  if (state.concentrating === true && !keepsConcentration(true, hpCurrent)) fail('Um personagem caído não consegue se concentrar.');
  if (state.concentrating === undefined && sheet.concentrating && !keepsConcentration(true, hpCurrent)) state.concentrating = false;
  if (source.spellSlotsSpent !== undefined) {
    const spent = source.spellSlotsSpent;
    if (
      !Array.isArray(spent) ||
      spent.length !== SPELL_SLOT_CAPS.length ||
      spent.some((count, circle) => boundedInteger(count, 0, sheet.spellSlots[circle]?.total ?? 0) === undefined)
    ) {
      fail('Espaços gastos devem estar entre 0 e o total de cada círculo.');
    }
    state.spellSlots = sheet.spellSlots.map((slot, circle) => ({ total: slot.total, spent: spent[circle] as number }));
  }
  const changes = Object.fromEntries(Object.entries(state).filter(([, value]) => value !== undefined));
  if (Object.keys(changes).length === 0) fail('Nada para atualizar.');
  return changes as Partial<Pick<CharacterRow, 'hpCurrent' | 'hpTemp' | 'hitDiceSpent' | 'deathSaves' | 'heroicInspiration' | 'coins' | 'spellSlots' | 'conditions' | 'concentrating'>>;
}

function parseCastChoice(body: Record<string, unknown>): CastChoice {
  if (body.ritual === true) return { ritual: true };
  if (typeof body.circle !== 'number') fail('Escolha o círculo do espaço ou conjure como ritual.');
  return { circle: body.circle };
}

/** Runs a handler whose parsing throws `InputError`, answering 422 with its message. */
export function characterRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth);

  routes.get('/', requireCampaignRole(), (c) => {
    const { db } = c.var.deps;
    const rows = db
      .select({
        id: characters.id,
        name: characters.name,
        race: characters.race,
        class: characters.class,
        level: characters.level,
        experience: characters.experience,
        pendingMilestones: characters.pendingMilestones,
        hp: characters.hp,
        hpCurrent: characters.hpCurrent,
        hpTemp: characters.hpTemp,
        ac: characters.ac,
        active: characters.active,
        ownerId: characters.ownerId,
        ownerName: users.name,
        avatarPath: assets.path,
      })
      .from(characters)
      .innerJoin(users, eq(users.id, characters.ownerId))
      .leftJoin(assets, eq(assets.id, characters.avatarAssetId))
      .where(eq(characters.campaignId, c.var.campaignId))
      .orderBy(characters.createdAt, characters.id)
      .all();
    return c.json({ characters: rows.map((row) => toSummary(row, c.var.deps.assets)) });
  });

  routes.post('/', requireCampaignRole(), async (c) => {
    const { db } = c.var.deps;
    const body = await c.req.json().catch(() => ({}));
    const result = await withInput(() => {
      const { core, official: sent, coinsDelta } = parseCharacterInput(body);
      if (coinsDelta !== undefined) fail('Mudança de moedas só vale ao editar a ficha.');
      checkAvatar(db, c.var.campaignId, core.avatarAssetId);
      const official = checkExpertise({ ...officialDefaults(), ...sent }, core.skills, sent.expertise !== undefined);
      // A new character starts rested: full hit points, nothing spent. The
      // player's first one in the campaign is the one they bring to the table.
      return db.transaction((tx) => tx
        .insert(characters)
        .values({
          id: randomUUID(),
          campaignId: c.var.campaignId,
          ownerId: c.var.user.id,
          ...core,
          ...officialColumns(official),
          spellSlots: official.spellSlotTotals.map((total) => ({ total, spent: 0 })),
          hpCurrent: core.hp,
          active: !activeCharacterOf(tx, c.var.campaignId, c.var.user.id),
        })
        .returning({ id: characters.id })
        .get());
    });
    if (isInputError(result)) return c.json({ error: result.inputError }, 422);
    c.var.deps.hub.publishCharactersChanged(c.var.campaignId);
    const row = characterSelect(db, c.var.campaignId, result.id)!;
    return c.json({ character: toSheet(row, c.var.deps.assets) }, 201);
  });

  routes.get('/:characterId', requireCampaignRole(), (c) => {
    const { db } = c.var.deps;
    const row = characterSelect(db, c.var.campaignId, c.req.param('characterId'));
    if (!row) return c.json({ error: 'Personagem não encontrado.' }, 404);
    return c.json({ character: toSheet(row, c.var.deps.assets) });
  });

  routes.patch('/:characterId', requireCampaignRole(), async (c) => {
    const { db } = c.var.deps;
    const characterId = c.req.param('characterId');
    const body = await c.req.json().catch(() => ({}));
    const result = await withInput(() =>
      db.transaction((tx) => {
        const row = characterSelect(tx, c.var.campaignId, characterId);
        if (!row) return { status: 404 as const, error: 'Personagem não encontrado.' };
        if (row.character.ownerId !== c.var.user.id) {
          return { status: 403 as const, error: 'Apenas o dono da ficha pode editá-la.' };
        }
        const current = toSheet(row, c.var.deps.assets);
        const { core, official: sent, coinsDelta } = parseCharacterInput(body);
        checkAvatar(tx, c.var.campaignId, core.avatarAssetId);
        // Fields the request did not send keep their stored value.
        const official = checkExpertise({ ...officialFromSheet(current), ...sent }, core.skills, sent.expertise !== undefined);
        // Aid in the running fight still counts on top of the new maximum.
        const hp = core.hp + hpMaxBonusOf(tx, current.id);
        const fitted = fitStateToSheet(current, { hp, level: core.level, spellSlotTotals: official.spellSlotTotals });
        let coins: Coins | undefined;
        if (coinsDelta !== undefined) {
          const applied = applyCoinDelta(current.coins, coinsDelta);
          if ('error' in applied) fail(coinChangeMessage(applied.error));
          coins = applied.coins;
        } else if (sent.coins !== undefined) {
          coins = sent.coins;
        }
        const { coins: _coins, ...officialWithoutCoins } = officialColumns(official);
        const pendingMilestones = consumePendingMilestones(current.pendingMilestones, current.level, core.level);
        tx.update(characters)
          .set({
            ...core,
            ...officialWithoutCoins,
            ...(coins === undefined ? {} : { coins }),
            pendingMilestones,
            hpCurrent: fitted.hpCurrent,
            hitDiceSpent: fitted.hitDiceSpent,
            spellSlots: fitted.spellSlots,
            updatedAt: new Date(),
          })
          .where(and(eq(characters.id, current.id), eq(characters.campaignId, c.var.campaignId)))
          .run();
        return { id: current.id };
      }),
    );
    if (isInputError(result)) return c.json({ error: result.inputError }, 422);
    if ('status' in result) return c.json({ error: result.error }, result.status);
    // Name, armor class and hit points show in the encounters the character is in.
    publishCharacterEncounters(c.var.deps, c.var.campaignId, result.id);
    c.var.deps.hub.publishCharactersChanged(c.var.campaignId);
    // And its token on the map.
    publishCharacterScenes(c.var.deps, c.var.campaignId, result.id);

    const updated = characterSelect(db, c.var.campaignId, result.id)!;
    return c.json({ character: toSheet(updated, c.var.deps.assets) });
  });

  // Play state without resending the sheet: a quick control must neither
  // depend on the whole form nor overwrite an edit made elsewhere.
  routes.patch('/:characterId/state', requireCampaignRole(), async (c) => {
    const { db } = c.var.deps;
    const row = characterSelect(db, c.var.campaignId, c.req.param('characterId'));
    if (!row) return c.json({ error: 'Personagem não encontrado.' }, 404);
    if (row.character.ownerId !== c.var.user.id) {
      return c.json({ error: 'Apenas o dono da ficha pode alterar o estado do personagem.' }, 403);
    }

    const characterId = row.character.id;
    const body = await c.req.json().catch(() => ({}));
    // A fight may have changed the sheet while the body arrived: read, decide
    // and write again with nothing in between.
    const result = await withInput(() =>
      db.transaction((tx) => {
        const current = characterSelect(tx, c.var.campaignId, characterId);
        if (!current) return false;
        const sheet = toSheet(current, c.var.deps.assets);
        const changes = parseStateInput(body, sheet, sheet.hp + hpMaxBonusOf(tx, characterId));
        tx.update(characters)
          .set({ ...changes, updatedAt: new Date() })
          .where(and(eq(characters.id, characterId), eq(characters.campaignId, c.var.campaignId)))
          .run();
        settleCharacterReminders(tx, characterId);
        const { touched, events, scenes } = settleCharacterConcentration(tx, c.var.campaignId, characterId, { userId: c.var.user.id, userName: c.var.user.name });
        bumpScenes(tx, scenes);
        return { touched, events, scenes, hpChanged: changes.hpCurrent !== undefined && changes.hpCurrent !== current.character.hpCurrent };
      }),
    );
    if (isInputError(result)) return c.json({ error: result.inputError }, 422);
    if (!result) return c.json({ error: 'Personagem não encontrado.' }, 404);
    for (const event of result.events) c.var.deps.hub.publish(c.var.campaignId, event);
    // An ally who lost Aid with this concentration changed too.
    publishSheetEncounters(c.var.deps, c.var.campaignId, [characterId, ...result.touched]);
    c.var.deps.hub.publishCharactersChanged(c.var.campaignId);
    // Falling to 0 or getting back up changes how its token looks on the map.
    if (result.hpChanged) publishCharacterScenes(c.var.deps, c.var.campaignId, characterId);
    // A summon that left with the concentration took its token (#114).
    publishScenes(c.var.deps, c.var.campaignId, result.scenes);

    const updated = characterSelect(db, c.var.campaignId, characterId)!;
    return c.json({ character: toSheet(updated, c.var.deps.assets) });
  });

  routes.post('/:characterId/activate', requireCampaignRole(), (c) => {
    const { db } = c.var.deps;
    const row = characterSelect(db, c.var.campaignId, c.req.param('characterId'));
    if (!row) return c.json({ error: 'Personagem não encontrado.' }, 404);
    if (row.character.ownerId !== c.var.user.id) {
      return c.json({ error: 'Apenas o dono pode escolher o personagem que leva à mesa.' }, 403);
    }
    const { id, campaignId, ownerId } = row.character;
    // Clear first: the partial unique index rejects a second active row.
    db.transaction((tx) => {
      tx.update(characters)
        .set({ active: false })
        .where(and(eq(characters.campaignId, campaignId), eq(characters.ownerId, ownerId), ne(characters.id, id)))
        .run();
      tx.update(characters).set({ active: true }).where(eq(characters.id, id)).run();
    });
    // The others' table and overview show who each player brings.
    c.var.deps.hub.publishCharactersChanged(campaignId);
    const updated = characterSelect(db, campaignId, id)!;
    return c.json({ character: toSheet(updated, c.var.deps.assets) });
  });

  routes.delete('/:characterId', requireCampaignRole(), (c) => {
    const { db } = c.var.deps;
    const row = characterSelect(db, c.var.campaignId, c.req.param('characterId'));
    if (!row) return c.json({ error: 'Personagem não encontrado.' }, 404);
    if (row.character.ownerId !== c.var.user.id && c.var.role !== 'master') {
      return c.json({ error: 'Apenas o dono ou o mestre podem excluir o personagem.' }, 403);
    }
    deleteCharacter(c.var.deps, c.var.campaignId, row.character.id, { userId: c.var.user.id, userName: c.var.user.name });
    c.var.deps.hub.publishCharactersChanged(c.var.campaignId);
    c.var.deps.hub.publishInventoryChanged(c.var.campaignId);
    return c.body(null, 204);
  });

  // Casting spends the slot, takes up concentration and tells the table, in
  // one write: the sheet and the feed never disagree about a slot.
  routes.post('/:characterId/cast', requireCampaignRole(), async (c) => {
    const { db, hub } = c.var.deps;
    const row = characterSelect(db, c.var.campaignId, c.req.param('characterId'));
    if (!row) return c.json({ error: 'Personagem não encontrado.' }, 404);
    if (row.character.ownerId !== c.var.user.id) {
      return c.json({ error: 'Apenas o dono pode conjurar pela ficha.' }, 403);
    }
    const characterId = row.character.id;
    const raw: unknown = await c.req.json().catch(() => null);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return c.json({ error: 'Envie a magia e o círculo do espaço.' }, 422);
    }
    const body = raw as Record<string, unknown>;
    const result = await withInput(() =>
      db.transaction((tx): { event: SpellCastSessionEvent; touched: Set<string>; ended: CombatSessionEvent[]; scenes: string[] } | false => {
        const current = characterSelect(tx, c.var.campaignId, characterId);
        if (!current) return false;
        const sheet = toSheet(current, c.var.deps.assets);
        const choice = parseCastChoice(body);
        const index = body.spellIndex;
        const spell = typeof index === 'number' && Number.isInteger(index) ? sheet.spells[index] : undefined;
        if (!spell) fail('Magia inválida.');
        if (body.spellName !== spell.name) fail('A lista de magias mudou. Confira a magia e conjure de novo.');
        if (!keepsConcentration(true, sheet.hpCurrent)) fail('Um personagem caído não consegue conjurar.');
        const cast = castSpell(spell, sheet.spellSlots, choice);
        if (!cast.ok) fail(cast.error);
        const where = and(eq(characters.id, characterId), eq(characters.campaignId, c.var.campaignId));
        let touched = new Set<string>();
        let ended: CombatSessionEvent[] = [];
        let scenes: string[] = [];
        if (spell.concentration && sheet.concentrating) {
          // A new concentration ends the old one: the saves still owed to keep
          // it go with it, before the new one starts.
          tx.update(characters).set({ concentrating: false }).where(where).run();
          settleCharacterReminders(tx, characterId);
          // So do the effects the old spell kept up (Bless on the party).
          // And the summons it held up (#114).
          ({ touched, events: ended, scenes } = settleCharacterConcentration(tx, c.var.campaignId, characterId, { userId: c.var.user.id, userName: c.var.user.name }));
          bumpScenes(tx, scenes);
        }
        tx.update(characters)
          .set({ spellSlots: cast.slots, ...(spell.concentration ? { concentrating: true } : {}), updatedAt: new Date() })
          .where(where)
          .run();
        settleCharacterReminders(tx, characterId);
        return {
          touched,
          ended,
          scenes,
          event: recordSpellCastEvent(tx, {
            campaignId: c.var.campaignId,
            userId: c.var.user.id,
            userName: c.var.user.name,
            payload: {
              kind: 'spell.cast',
              characterId,
              characterName: sheet.name,
              spellName: spell.name,
              spellLevel: spell.level,
              circle: cast.circle,
              concentration: spell.concentration,
            },
          }),
        };
      }),
    );
    if (isInputError(result)) return c.json({ error: result.inputError }, 422);
    if (!result) return c.json({ error: 'Personagem não encontrado.' }, 404);
    // The old concentration's effects ended before the new spell was cast.
    for (const event of result.ended) hub.publish(c.var.campaignId, event);
    hub.publish(c.var.campaignId, result.event);
    publishSheetEncounters(c.var.deps, c.var.campaignId, [characterId, ...result.touched]);
    publishScenes(c.var.deps, c.var.campaignId, result.scenes);
    hub.publishCharactersChanged(c.var.campaignId);
    const updated = characterSelect(db, c.var.campaignId, characterId)!;
    return c.json({ character: toSheet(updated, c.var.deps.assets), event: result.event }, 201);
  });

  routes.post('/:characterId/rolls', requireCampaignRole(), async (c) => {
    const { db, hub } = c.var.deps;
    const row = characterSelect(db, c.var.campaignId, c.req.param('characterId'));
    if (!row) return c.json({ error: 'Personagem não encontrado.' }, 404);
    if (row.character.ownerId !== c.var.user.id) {
      return c.json({ error: 'Apenas o dono pode rolar a partir da ficha.' }, 403);
    }

    const body = (await c.req.json().catch(() => ({}))) as LinkedRollRequest;
    const sheet = toSheet(row, c.var.deps.assets);
    const parsed = parseLinkedRoll(body, sheet);
    if ('error' in parsed) return c.json({ error: parsed.error }, 422);

    const characterId = row.character.id;
    // A valid attack roll has a valid index: parseLinkedRoll checked it.
    const used = body.kind === 'attack' ? sheet.attacks[Number(body.attackIndex)] : undefined;
    const outcome = db.transaction((tx) => {
      // In a running fight the attack spends the turn as the combat's own does.
      const refused = used ? spendSheetAttack(tx, c.var.campaignId, characterId, used.cost) : null;
      if (refused) return { error: refused };
      return {
        event: recordRollEvent(tx, {
          campaignId: c.var.campaignId,
          userId: c.var.user.id,
          userName: c.var.user.name,
          secret: false,
          payload: parsed.payload,
        }),
      };
    });
    if ('error' in outcome) return c.json({ error: outcome.error }, 422);
    hub.publish(c.var.campaignId, outcome.event);
    if (used) publishCharacterEncounters(c.var.deps, c.var.campaignId, characterId);
    return c.json({ event: outcome.event }, 201);
  });

  return routes;
}

function activeCharacterOf(db: Pick<Db, 'select'>, campaignId: string, ownerId: string) {
  return db
    .select({ id: characters.id })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), eq(characters.ownerId, ownerId), eq(characters.active, true)))
    .get();
}

/**
 * The account gallery: every sheet of the signed-in player, in the campaigns
 * they still belong to. Reading a sheet requires membership, even for its
 * owner, so a campaign the player left takes its sheets out of the gallery.
 */
export function myCharacterRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth);

  routes.get('/', (c) => {
    const { db } = c.var.deps;
    const rows = db
      .select({ character: characters, ownerName: users.name, avatarPath: assets.path, campaignName: campaigns.name, campaignArchivedAt: campaigns.archivedAt })
      .from(characters)
      .innerJoin(campaignMembers, and(
        eq(campaignMembers.campaignId, characters.campaignId),
        eq(campaignMembers.userId, c.var.user.id),
      ))
      .innerJoin(campaigns, eq(campaigns.id, characters.campaignId))
      .innerJoin(users, eq(users.id, characters.ownerId))
      .leftJoin(assets, eq(assets.id, characters.avatarAssetId))
      .where(eq(characters.ownerId, c.var.user.id))
      .orderBy(asc(characters.createdAt), asc(characters.id))
      .all();
    const mine: MyCharacter[] = rows.map(({ campaignName, campaignArchivedAt, ...row }) => ({
      ...toSheet(row, c.var.deps.assets),
      campaignName,
      campaignArchivedAt: campaignArchivedAt?.toISOString() ?? null,
    }));
    return c.json({ characters: mine });
  });

  return routes;
}

type LinkedRollResult = { error: string } | { payload: RollPayload };

/**
 * Every linked roll is a single d20 plus a bonus the server derives from the
 * sheet, and the situational modifier the player typed, if any.
 */
function d20(
  sheet: CharacterSheet,
  bonus: number,
  mode: RollMode,
  extra: ParsedBonus | undefined,
  details: Pick<RollPayload, 'rollKind' | 'attackName' | 'ability' | 'skill'>,
): LinkedRollResult {
  if (extra && !bonusFits({ dice: 1, modifier: bonus }, extra)) return { error: BONUS_TOO_BIG };
  const result = rollTest(bonus, mode, extra);
  return { payload: { kind: 'roll', ...result, ...details, characterId: sheet.id, characterName: sheet.name } };
}

function parseLinkedRoll(body: LinkedRollRequest, sheet: CharacterSheet): LinkedRollResult {
  const kind = body?.kind;

  // An unknown mode is a malformed request, not "normal": silently rolling
  // without the requested advantage would hide the client's bug.
  const rawMode = body?.mode;
  if (rawMode !== undefined && !isRollMode(rawMode)) return { error: 'Modo de rolagem inválido.' };
  const mode: RollMode = rawMode ?? 'normal';
  // Read before anything is rolled: a typo in the modifier rolls nothing.
  const extra = readRollBonus(body?.bonus);
  if ('error' in extra) return { error: extra.error };

  if (kind === 'attack') {
    const index = body?.attackIndex;
    const attack = Number.isInteger(index) ? sheet.attacks[Number(index)] : undefined;
    if (!attack) return { error: 'Ataque inválido.' };
    const details = {
      rollKind: 'attack' as const,
      attackName: attack.name,
      // As the row reads now: editing the sheet later does not rewrite the feed.
      ...(attack.range ? { attackRange: attack.range } : {}),
      attackerSource: 'character' as const,
    };
    if (attack.kind === 'save') {
      // The target rolls the save: there is no attack roll, only the damage.
      if (mode !== 'normal') return { error: 'Vantagem e desvantagem não se aplicam a um ataque por salvaguarda.' };
      const save = { dc: attack.dc, ability: attack.saveAbility };
      // Only the effect (Graxa): nothing to roll, the feed calls for the save.
      if (!hasDamage(attack)) {
        return { payload: { kind: 'roll', ...noRoll(), ...details, save, characterId: sheet.id, characterName: sheet.name } };
      }
      const damage = rollDamage(attack.damage, false, Math.random, extra.damage);
      if (!damage) return { error: extra.damage ? BONUS_TOO_BIG : 'A expressão de dano deste ataque é inválida.' };
      return {
        payload: {
          kind: 'roll',
          ...damage,
          mode,
          ...details,
          damage: { ...damage, damageType: attack.damageType },
          save,
          characterId: sheet.id,
          characterName: sheet.name,
        },
      };
    }
    // Outside a fight there is no target: the damage is rolled afterwards, if it hit.
    if (extra.roll && !bonusFits({ dice: 1, modifier: attack.bonus }, extra.roll)) return { error: BONUS_TOO_BIG };
    const hit = rollAttackHit(attack.bonus, mode, Math.random, extra.roll);
    const { critical, ...result } = hit;
    return {
      payload: {
        kind: 'roll',
        ...result,
        ...details,
        critical,
        damageRollable: { expression: attack.damage, damageType: attack.damageType },
        characterId: sheet.id,
        characterName: sheet.name,
      },
    };
  }

  if (kind === 'check' || kind === 'save') {
    const ability = body?.ability;
    if (!isAbility(ability)) return { error: 'Atributo inválido.' };
    const bonus = kind === 'save' ? saveBonus(sheet, ability) : (abilityModifier(sheet.abilityScores[ability]) ?? 0);
    return d20(sheet, bonus, mode, extra.roll, { rollKind: kind, ability });
  }

  if (kind === 'skill') {
    const skill = body?.skill;
    if (!isSkill(skill)) return { error: 'Perícia inválida.' };
    return d20(sheet, skillBonus(sheet, skill), mode, extra.roll, { rollKind: 'skill', ability: skillAbility(skill), skill });
  }

  if (kind === 'initiative') {
    return d20(sheet, initiative(sheet), mode, extra.roll, { rollKind: 'initiative', ability: 'dexterity' });
  }

  if (kind === 'spellAttack') {
    const bonus = spellAttackBonus(sheet);
    if (bonus === null || !sheet.spellcastingAbility) {
      return { error: 'O personagem não tem atributo de conjuração.' };
    }
    return d20(sheet, bonus, mode, extra.roll, { rollKind: 'spellAttack', ability: sheet.spellcastingAbility });
  }

  return { error: 'Tipo de rolagem inválido.' };
}
