/**
 * Client-side validation of a character sheet. The server stays authoritative
 * and validates the raw request again; this module exists so the editor can
 * show an error next to the field before a round trip. Same bounds as the
 * server (`CHARACTER_LIMITS`), same visible language (pt-BR).
 */

import { ABILITIES, isAbility } from './modifiers.ts';
import { parseDiceExpression } from './dice.ts';
import { hasDamage, isSaveEffect } from './attack.ts';
import { CHARACTER_LIMITS as L, COINS, SPELL_SLOT_CAPS, isSize, isSpeed, type Coins } from './sheet.ts';
import { TURN_LIMITS, isAttacksPerAction } from './turn.ts';
import { STATBLOCK_LIMITS as S, isChallengeRating } from './combat.ts';
import type { AttackInput, CharacterInput, StatblockInput, SummonSheetInput } from './api.ts';
import type { ImportedAttack } from './sheet-import.ts';

export type CharacterFieldErrors = Partial<
  Record<
    | 'name'
    | 'race'
    | 'class'
    | 'subclass'
    | 'background'
    | 'alignment'
    | 'level'
    | 'experience'
    | 'hp'
    | 'ac'
    | 'speed'
    | 'attacksPerAction'
    | 'initiativeBonus'
    | 'passivePerceptionBonus'
    | 'abilityScores'
    | 'expertise'
    | 'weaponProficiencies'
    | 'toolProficiencies'
    | 'attacks'
    | 'features'
    | 'speciesTraits'
    | 'feats'
    | 'spellBonus'
    | 'spellSlotTotals'
    | 'spells'
    | 'appearance'
    | 'description'
    | 'languages'
    | 'equipment'
    | 'attunedItems'
    | 'coins',
    string
  >
>;

function inRange(value: number | null, min: number, max: number) {
  return value !== null && Number.isInteger(value) && value >= min && value <= max;
}

function tooLong(value: string | undefined, limit: number) {
  return (value ?? '').length > limit;
}

function badList(items: readonly string[] | undefined) {
  return (items ?? []).length > L.listItems || (items ?? []).some((item) => item.length > L.listItem);
}

/** A dice expression; a save may leave it empty when it deals no damage. */
function validDamage(attack: AttackInput | ImportedAttack): boolean {
  if (attack.kind === 'save' && !hasDamage(attack)) return true;
  return parseDiceExpression(attack.damage) !== undefined;
}

/** Sheets and statblocks share the attack rules; only the count differs. */
function attackListError(attacks: ReadonlyArray<AttackInput | ImportedAttack>, max: number): string | undefined {
  if (attacks.length > max) return `Limite de ${max} ataques.`;
  if (attacks.some((attack) => attack.name.trim().length === 0 || !validDamage(attack))) {
    return 'Cada ataque precisa de nome e de dano como expressão (ex.: 1d8+3). Numa salvaguarda, o dano pode ficar vazio.';
  }
  if (attacks.some((attack) => attack.kind !== 'save' && !inRange(attack.bonus, -L.attackBonus, L.attackBonus))) {
    return `Bônus de ataque deve ser um número entre -${L.attackBonus} e ${L.attackBonus}.`;
  }
  if (attacks.some((attack) => attack.kind === 'save' && !inRange(attack.dc, L.saveDc.min, L.saveDc.max))) {
    return `CD deve ser um número entre ${L.saveDc.min} e ${L.saveDc.max}.`;
  }
  if (attacks.some((attack) => attack.kind === 'save' && !isAbility(attack.saveAbility))) {
    return 'Informe o atributo do teste de resistência.';
  }
  if (attacks.some((attack) => attack.kind === 'save' && 'onSave' in attack && attack.onSave !== undefined && !isSaveEffect(attack.onSave))) {
    return 'Escolha o que o alvo sofre ao passar na salvaguarda: metade do dano ou nada.';
  }
  if (attacks.some((attack) => tooLong(attack.damageType, L.damageType) || tooLong(attack.notes, L.attackNotes))) {
    return `Tipo de dano até ${L.damageType} caracteres e notas até ${L.attackNotes}.`;
  }
  if (attacks.some((attack) => 'range' in attack && tooLong(attack.range, L.attackRange))) {
    return `Alcance até ${L.attackRange} caracteres.`;
  }
  return undefined;
}

/** Empty when the sheet is valid; each key maps to a player-facing message. */
/** The editor's input, or a sheet imported from a PDF whose blanks are still `null`. */
type ValidatedInput = Omit<CharacterInput, 'attacks'> & { attacks: ReadonlyArray<AttackInput | ImportedAttack> };

export function validateCharacterInput(input: ValidatedInput, coinsBase?: Coins): CharacterFieldErrors {
  const errors: CharacterFieldErrors = {};

  if (input.name.trim().length === 0) errors.name = 'Informe o nome do personagem.';
  else if (input.name.length > L.name) errors.name = `O nome deve ter até ${L.name} caracteres.`;
  if (input.race.trim().length === 0) errors.race = 'Informe a espécie.';
  if (input.class.trim().length === 0) errors.class = 'Informe a classe.';
  if (tooLong(input.subclass, L.shortText)) errors.subclass = `A subclasse deve ter até ${L.shortText} caracteres.`;
  if (tooLong(input.background, L.shortText)) errors.background = `O antecedente deve ter até ${L.shortText} caracteres.`;
  if (tooLong(input.alignment, L.shortText)) errors.alignment = `O alinhamento deve ter até ${L.shortText} caracteres.`;

  if (!inRange(input.level, L.level.min, L.level.max)) {
    errors.level = `Nível deve ser um número entre ${L.level.min} e ${L.level.max}.`;
  }
  if (input.experience !== undefined && !inRange(input.experience, L.experience.min, L.experience.max)) {
    errors.experience = `XP deve ser um número entre ${L.experience.min} e ${L.experience.max}.`;
  }
  if (!inRange(input.hp, L.hp.min, L.hp.max)) {
    errors.hp = `PV máximo deve ser um número entre ${L.hp.min} e ${L.hp.max}.`;
  }
  if (!inRange(input.ac, L.ac.min, L.ac.max)) {
    errors.ac = `CA deve ser um número entre ${L.ac.min} e ${L.ac.max}.`;
  }
  if (input.speed !== undefined && !isSpeed(input.speed)) {
    errors.speed = `Deslocamento deve estar entre ${L.speed.min} e ${L.speed.max} metros.`;
  }
  if (input.attacksPerAction !== undefined && input.attacksPerAction !== null && !isAttacksPerAction(input.attacksPerAction)) {
    errors.attacksPerAction = `Ataques por ação deve ser um número entre ${TURN_LIMITS.attacksPerAction.min} e ${TURN_LIMITS.attacksPerAction.max}.`;
  }
  for (const key of ['initiativeBonus', 'passivePerceptionBonus', 'spellBonus'] as const) {
    const value = input[key];
    if (value !== undefined && !inRange(value, L.adjustment.min, L.adjustment.max)) {
      errors[key] = `O ajuste deve ser um número entre ${L.adjustment.min} e ${L.adjustment.max}.`;
    }
  }

  if (
    ABILITIES.some((ability) => !inRange(input.abilityScores[ability], L.abilityScore.min, L.abilityScore.max))
  ) {
    errors.abilityScores = `Atributos devem ser números entre ${L.abilityScore.min} e ${L.abilityScore.max}.`;
  }

  const proficientSkills = new Set(input.skills);
  if ((input.expertise ?? []).some((skill) => !proficientSkills.has(skill))) {
    errors.expertise = 'Especialização exige proficiência na perícia.';
  }
  if (tooLong(input.weaponProficiencies, L.proficiencyText)) {
    errors.weaponProficiencies = `Use até ${L.proficiencyText} caracteres.`;
  }
  if (tooLong(input.toolProficiencies, L.proficiencyText)) {
    errors.toolProficiencies = `Use até ${L.proficiencyText} caracteres.`;
  }

  const attacksError = attackListError(input.attacks, L.attacks);
  if (attacksError) errors.attacks = attacksError;

  const listMessage = `Até ${L.listItems} itens, cada um com até ${L.listItem} caracteres.`;
  if (badList(input.features)) errors.features = listMessage;
  if (badList(input.speciesTraits)) errors.speciesTraits = listMessage;
  if (badList(input.feats)) errors.feats = listMessage;

  if (
    input.spellSlotTotals !== undefined &&
    (input.spellSlotTotals.length !== SPELL_SLOT_CAPS.length ||
      input.spellSlotTotals.some((total, circle) => !inRange(total, 0, SPELL_SLOT_CAPS[circle] ?? 0)))
  ) {
    errors.spellSlotTotals = 'Cada círculo aceita de 0 até o número de espaços da ficha.';
  }
  const spells = input.spells ?? [];
  if (spells.length > L.spells) {
    errors.spells = `Limite de ${L.spells} magias.`;
  } else if (spells.some((spell) => !inRange(spell.level, 0, 9) || spell.name.trim().length === 0)) {
    errors.spells = 'Cada magia precisa de nome e de círculo entre 0 (truque) e 9.';
  } else if (
    spells.some(
      (spell) =>
        spell.name.length > L.spellName ||
        spell.castingTime.length > L.spellShortText ||
        spell.range.length > L.spellShortText ||
        spell.notes.length > L.spellNotes,
    )
  ) {
    errors.spells = `Nome até ${L.spellName} caracteres, tempo e alcance até ${L.spellShortText}, notas até ${L.spellNotes}.`;
  }

  if (tooLong(input.appearance, L.appearance)) errors.appearance = `Use até ${L.appearance} caracteres.`;
  if (tooLong(input.description, L.description)) errors.description = `Use até ${L.description} caracteres.`;
  if (tooLong(input.languages, L.languages)) errors.languages = `Use até ${L.languages} caracteres.`;
  if (tooLong(input.equipment, L.equipment)) errors.equipment = `Use até ${L.equipment} caracteres.`;
  const attuned = input.attunedItems ?? [];
  if (attuned.length > L.attunedItems) {
    errors.attunedItems = `Um personagem se sintoniza com até ${L.attunedItems} itens.`;
  } else if (attuned.some((item) => item.trim().length === 0 || item.length > L.attunedItem)) {
    errors.attunedItems = `Cada item sintonizado precisa de nome com até ${L.attunedItem} caracteres.`;
  }
  if (input.coins && COINS.some((coin) => !inRange(input.coins![coin], 0, L.coins))) {
    errors.coins = `Moedas devem ser números entre 0 e ${L.coins}.`;
  }
  if (input.coinsDelta) {
    const delta = input.coinsDelta;
    const invalid = COINS.some((coin) => {
      const change = delta[coin];
      if (change === undefined) return false;
      if (!Number.isInteger(change)) return true;
      const value = (coinsBase?.[coin] ?? 0) + change;
      return value < 0 || value > L.coins;
    });
    if (invalid) errors.coins = `Moedas devem ser números entre 0 e ${L.coins}.`;
  }

  return errors;
}

export type StatblockFieldErrors = Partial<
  Record<
    | 'name'
    | 'creatureType'
    | 'challengeRating'
    | 'ac'
    | 'hpAverage'
    | 'hpFormula'
    | 'speed'
    | 'attacksPerAction'
    | 'initiativeBonus'
    | 'abilityScores'
    | 'saveBonuses'
    | 'attacks'
    | 'traits'
    | 'actions'
    | 'reactions',
    string
  >
>;

/** The editor's input, or a statblock imported from a PDF whose blanks are still `null`. */
type ValidatedStatblock = Omit<StatblockInput, 'attacks'> & { attacks: ReadonlyArray<AttackInput | ImportedAttack> };

/** Same contract as `validateCharacterInput`, for a bestiary entry. */
export function validateStatblockInput(input: ValidatedStatblock): StatblockFieldErrors {
  const errors: StatblockFieldErrors = {};

  if (input.name.trim().length === 0) errors.name = 'Informe o nome da criatura.';
  else if (input.name.length > S.name) errors.name = `O nome deve ter até ${S.name} caracteres.`;
  if (tooLong(input.creatureType, S.creatureType)) errors.creatureType = `Use até ${S.creatureType} caracteres.`;
  if (input.challengeRating !== '' && !isChallengeRating(input.challengeRating)) {
    errors.challengeRating = 'ND deve ser 0, 1/8, 1/4, 1/2 ou um número de 1 a 30.';
  }

  if (!inRange(input.ac, S.ac.min, S.ac.max)) errors.ac = `CA deve ser um número entre ${S.ac.min} e ${S.ac.max}.`;
  if (!inRange(input.hpAverage, S.hp.min, S.hp.max)) {
    errors.hpAverage = `PV deve ser um número entre ${S.hp.min} e ${S.hp.max}.`;
  }
  if (input.hpFormula !== '' && (input.hpFormula.length > S.hpFormula || !parseDiceExpression(input.hpFormula))) {
    errors.hpFormula = 'Use uma expressão de dados (ex.: 2d8+2) ou deixe em branco.';
  }
  if (tooLong(input.speed, S.speed)) errors.speed = `Use até ${S.speed} caracteres.`;
  if (input.attacksPerAction !== undefined && !isAttacksPerAction(input.attacksPerAction)) {
    errors.attacksPerAction = `Ataques por ação deve ser um número entre ${TURN_LIMITS.attacksPerAction.min} e ${TURN_LIMITS.attacksPerAction.max}.`;
  }
  if (!inRange(input.initiativeBonus, S.initiativeBonus.min, S.initiativeBonus.max)) {
    errors.initiativeBonus = `O bônus deve ser um número entre ${S.initiativeBonus.min} e ${S.initiativeBonus.max}.`;
  }
  if (
    ABILITIES.some((ability) => !inRange(input.abilityScores[ability], L.abilityScore.min, L.abilityScore.max))
  ) {
    errors.abilityScores = `Atributos devem ser números entre ${L.abilityScore.min} e ${L.abilityScore.max}.`;
  }

  const bonuses = Object.entries(input.saveBonuses ?? {});
  if (bonuses.some(([ability, bonus]) => !isAbility(ability) || !inRange(bonus, S.saveBonus.min, S.saveBonus.max))) {
    errors.saveBonuses = `O bônus de salvaguarda deve ser um número entre ${S.saveBonus.min} e ${S.saveBonus.max}.`;
  }

  const attacksError = attackListError(input.attacks, S.attacks);
  if (attacksError) errors.attacks = attacksError;

  for (const key of ['traits', 'actions', 'reactions'] as const) {
    if (tooLong(input[key], S.text)) errors[key] = `Use até ${S.text} caracteres.`;
  }

  return errors;
}

/** Enough of an attack for the list rules to read it; anything else is refused whole. */
function isAttackShape(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const attack = value as Record<string, unknown>;
  return typeof attack.name === 'string' && typeof attack.damage === 'string';
}

export type SummonFieldErrors = Partial<
  Record<'name' | 'size' | 'ac' | 'hp' | 'speed' | 'initiativeBonus' | 'attacksPerAction' | 'attacks', string>
>;

/**
 * Same contract as `validateStatblockInput`, for the simple sheet of a summon
 * a player makes (#114): the bestiary's bounds, the sheet's speed in metres.
 */
export function validateSummonSheet(input: SummonSheetInput): SummonFieldErrors {
  const errors: SummonFieldErrors = {};
  if (typeof input.name !== 'string' || input.name.trim().length === 0) errors.name = 'Informe o nome da invocação.';
  else if (input.name.length > S.name) errors.name = `O nome deve ter até ${S.name} caracteres.`;
  if (!isSize(input.size)) errors.size = 'Tamanho inválido.';
  if (!inRange(input.ac, S.ac.min, S.ac.max)) errors.ac = `CA deve ser um número entre ${S.ac.min} e ${S.ac.max}.`;
  if (!inRange(input.hp, S.hp.min, S.hp.max)) errors.hp = `PV deve ser um número entre ${S.hp.min} e ${S.hp.max}.`;
  if (!isSpeed(input.speed)) {
    errors.speed = `Deslocamento deve estar entre ${L.speed.min} e ${L.speed.max} metros, com até uma casa decimal.`;
  }
  if (!inRange(input.initiativeBonus, S.initiativeBonus.min, S.initiativeBonus.max)) {
    errors.initiativeBonus = `O bônus deve ser um número entre ${S.initiativeBonus.min} e ${S.initiativeBonus.max}.`;
  }
  if (input.attacksPerAction !== undefined && !isAttacksPerAction(input.attacksPerAction)) {
    errors.attacksPerAction = `Ataques por ação deve ser um número entre ${TURN_LIMITS.attacksPerAction.min} e ${TURN_LIMITS.attacksPerAction.max}.`;
  }
  const attacksError =
    Array.isArray(input.attacks) && input.attacks.every(isAttackShape)
      ? attackListError(input.attacks, S.attacks)
      : 'Ataques inválidos.';
  if (attacksError) errors.attacks = attacksError;
  return errors;
}
