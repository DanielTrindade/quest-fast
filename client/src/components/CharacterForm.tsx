import { useEffect, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { Crop, ImageSquare, Plus, Trash } from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import {
  ABILITIES,
  ARMOR_TRAINING,
  COINS,
  HIT_DICE,
  SIZES,
  SKILLS,
  SKILL_ABILITIES,
  SPELL_SLOT_CAPS,
  classAttacksPerAction,
  skillBonus,
  skillProficiency,
  validateCharacterInput,
  type Ability,
  type ArmorTraining,
  type CharacterFieldErrors,
  type CharacterInput,
  type CharacterSheet,
  type Coin,
  type HitDie,
  type ImportedAttack,
  type ImportedSheet,
  type ProficiencyLevel,
  type SheetImportResult,
  type Size,
  type Skill,
  type AvatarCrop,
} from '@quest-fast/shared';
import { AttackListEditor } from './AttackListEditor';
import { AbilityInput } from './AbilityInput';
import { Avatar } from './Avatar';
import { AvatarCropDialog } from './AvatarCropDialog';
import { Button } from './Button';
import { Field } from './Field';
import { FormFooter } from './FormFooter';
import { ProficiencyToggle } from './ProficiencyToggle';
import { SelectField } from './SelectField';
import { SheetImport, type SheetImportStatus } from './SheetImport';
import { SheetTabPanel, SheetTabs } from './SheetTabs';
import { ApiError, api } from '../lib/api';
import { UnreadableSheetError, readSheetPdf } from '../lib/sheet-pdf';
import { ABILITY_LABELS, SKILL_LABELS } from '../lib/5e';
import { ARMOR_TRAINING_LABELS, COIN_LABELS, SIZE_LABELS, circleLabel, signedBonus } from '../lib/sheet-labels';
import { newRowId, numberValue, toAttackInputs, toFormAttacks } from '../lib/form-attacks';
import { formCoins } from '../lib/form-coins';
import { formExperience } from '../lib/form-experience';
import { abilitiesGrid, checkChip, fieldset, fileButton, form, formTabs, grid2, grid3, itemCard, itemHead, legendNote, lock } from './form-styles';
import { checkLabel } from './ui/segmented';

function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Algo deu errado. Tente novamente.';
}

const SKILLS_GROUPED = ABILITIES.reduce<Record<Ability, Skill[]>>(
  (groups, ability) => {
    groups[ability] = SKILLS.filter((skill) => SKILL_ABILITIES[skill] === ability)
      .sort((a, b) => SKILL_LABELS[a].localeCompare(SKILL_LABELS[b], 'pt-BR'));
    return groups;
  },
  { strength: [], dexterity: [], constitution: [], intelligence: [], wisdom: [], charisma: [] },
);

/** The sections of the official sheet, in its order. */
const TABS = [
  { id: 'identity', label: 'Identidade e combate' },
  { id: 'abilities', label: 'Atributos e perícias' },
  { id: 'attacks', label: 'Ataques e características' },
  { id: 'spells', label: 'Magias' },
  { id: 'inventory', label: 'Inventário e história' },
] as const;
type FormTab = (typeof TABS)[number]['id'];

const ERROR_TAB: Record<keyof CharacterFieldErrors, FormTab> = {
  name: 'identity',
  race: 'identity',
  class: 'identity',
  subclass: 'identity',
  // "background" é o antecedente da ficha, não uma cor.
  // eslint-disable-next-line local/no-raw-color
  background: 'identity',
  alignment: 'identity',
  level: 'identity',
  experience: 'identity',
  hp: 'identity',
  ac: 'identity',
  speed: 'identity',
  attacksPerAction: 'identity',
  initiativeBonus: 'identity',
  passivePerceptionBonus: 'identity',
  abilityScores: 'abilities',
  expertise: 'abilities',
  weaponProficiencies: 'abilities',
  toolProficiencies: 'abilities',
  attacks: 'attacks',
  features: 'attacks',
  speciesTraits: 'attacks',
  feats: 'attacks',
  spellBonus: 'spells',
  spellSlotTotals: 'spells',
  spells: 'spells',
  appearance: 'inventory',
  description: 'inventory',
  languages: 'inventory',
  equipment: 'inventory',
  attunedItems: 'inventory',
  coins: 'inventory',
};

/** Numbers stay text while typed, like the attack rows (see `FormAttack`). */
type FormSpell = {
  rowId: string;
  level: string;
  name: string;
  castingTime: string;
  range: string;
  concentration: boolean;
  ritual: boolean;
  material: boolean;
  notes: string;
};

function isScore(value: string) {
  const score = Number(value);
  return Number.isInteger(score) && score >= 1 && score <= 30;
}

function lines(text: string) {
  return text.split('\n').map((line) => line.trim()).filter(Boolean);
}

/** The three fixed attunement slots of the official sheet. */
const ATTUNED_SLOTS = ['attuned-1', 'attuned-2', 'attuned-3'] as const;

/**
 * What the editor reads from a sheet: the stored one, or one imported from a
 * PDF, whose attacks may still have blanks (`null`) to fill.
 */
type SheetDraft = Omit<
  CharacterSheet,
  'id' | 'campaignId' | 'ownerId' | 'ownerName' | 'hpCurrent' | 'hpTemp' | 'hitDiceSpent' | 'deathSaves' | 'heroicInspiration' | 'conditions' | 'concentrating' | 'active' | 'avatarUrl' | 'pendingMilestones' | 'attacks'
> & { attacks: ImportedAttack[] };

function draftFromImport({ spellSlotTotals, ...imported }: ImportedSheet): SheetDraft {
  return {
    ...imported,
    spellSlots: spellSlotTotals.map((total) => ({ total, spent: 0 })),
    avatarAssetId: null,
  };
}

function freshState(character: SheetDraft | null) {
  return {
    name: character?.name ?? '',
    race: character?.race ?? '',
    className: character?.class ?? '',
    subclass: character?.subclass ?? '',
    background: character?.background ?? '',
    alignment: character?.alignment ?? '',
    level: character ? String(character.level) : '1',
    experience: character ? String(character.experience) : '0',
    size: (character?.size ?? 'medium') as Size,
    hp: character ? String(character.hp) : '10',
    ac: character ? String(character.ac) : '10',
    shield: character?.shield ?? false,
    speed: character ? String(character.speed) : '9',
    /** Empty: the class and level decide. */
    attacksPerAction: character?.attacksPerAction ? String(character.attacksPerAction) : '',
    hitDie: String(character?.hitDie ?? 8),
    initiativeBonus: String(character?.initiativeBonus ?? 0),
    passivePerceptionBonus: String(character?.passivePerceptionBonus ?? 0),
    abilityScores: Object.fromEntries(ABILITIES.map((ability) => [ability, String(character?.abilityScores[ability] ?? 10)])) as Record<Ability, string>,
    saves: character?.saves ?? [],
    proficiency: Object.fromEntries(
      SKILLS.map((skill) => [skill, character ? skillProficiency(character, skill) : 'none']),
    ) as Record<Skill, ProficiencyLevel>,
    armorTraining: character?.armorTraining ?? [],
    weaponProficiencies: character?.weaponProficiencies ?? '',
    toolProficiencies: character?.toolProficiencies ?? '',
    attacks: toFormAttacks(character?.attacks ?? []),
    featuresText: character?.features.join('\n') ?? '',
    speciesTraitsText: character?.speciesTraits.join('\n') ?? '',
    featsText: character?.feats.join('\n') ?? '',
    spellcastingAbility: (character?.spellcastingAbility ?? '') as Ability | '',
    spellBonus: String(character?.spellBonus ?? 0),
    spellSlotTotals: SPELL_SLOT_CAPS.map((_, circle) => String(character?.spellSlots[circle]?.total ?? 0)),
    spells: (character?.spells ?? []).map((spell): FormSpell => ({ rowId: newRowId(), ...spell, level: String(spell.level) })),
    appearance: character?.appearance ?? '',
    description: character?.description ?? '',
    languages: character?.languages ?? '',
    equipment: character?.equipment ?? '',
    attunedItems: [0, 1, 2].map((index) => character?.attunedItems[index] ?? ''),
    coins: Object.fromEntries(COINS.map((coin) => [coin, String(character?.coins[coin] ?? 0)])) as Record<Coin, string>,
    avatarAssetId: character?.avatarAssetId ?? null,
  };
}

type FormState = ReturnType<typeof freshState>;
type FormSet = <K extends keyof FormState>(key: K, value: FormState[K]) => void;
type ClearFieldError = (key: keyof CharacterFieldErrors) => void;

type PanelProps = {
  /** The id of the selected tab, as `SheetTabPanel` expects. */
  idPrefix: string;
  active: string;
  state: FormState;
  set: FormSet;
  errors: CharacterFieldErrors;
  clearError: ClearFieldError;
};

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={checkLabel}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function IdentityPanel({
  idPrefix,
  active,
  state,
  set,
  errors,
  clearError,
  avatarUrl,
  uploadError,
  onAvatarPick,
  onAvatarReframe,
  onAvatarRemove,
  importer,
  locked,
}: PanelProps & {
  avatarUrl: string | null;
  uploadError: string | null;
  onAvatarPick: (file: File) => void;
  /** Only while the picked file is still in memory: a saved avatar is already cut. */
  onAvatarReframe?: () => void;
  onAvatarRemove: () => void;
  /** Only offered while creating: importing over a saved sheet would replace it. */
  importer?: ReactNode;
  /** While a PDF is read, the fields it will replace stay closed; the avatar does not come from it. */
  locked: boolean;
}) {
  return (
    <SheetTabPanel idPrefix={idPrefix} id="identity" active={active}>
      {importer}
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={state.name || '?'} src={avatarUrl ?? undefined} variant="character" size="lg" />
        <div className="flex flex-wrap items-center gap-2">
          <label className={fileButton}>
            <ImageSquare size={18} aria-hidden="true" />
            {state.avatarAssetId ? 'Trocar avatar' : 'Enviar avatar'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => {
                const file = event.target.files?.[0];
                // Cleared so picking the same file again still opens the framing.
                event.target.value = '';
                if (file) onAvatarPick(file);
              }}
            />
          </label>
          {onAvatarReframe && state.avatarAssetId && (
            <Button variant="secondary" type="button" onClick={onAvatarReframe}>
              <Crop size={18} aria-hidden="true" />
              Ajustar enquadramento
            </Button>
          )}
          {state.avatarAssetId && (
            <Button variant="ghost" type="button" onClick={onAvatarRemove}>
              Remover
            </Button>
          )}
          {uploadError && (
            <p role="alert" className="text-small text-danger-text">
              {uploadError}
            </p>
          )}
        </div>
      </div>

      <fieldset className={lock} disabled={locked}>
      <fieldset className={fieldset}>
        <legend>Identidade</legend>
        <div className={grid2}>
          <Field label="Nome do personagem" required maxLength={80} value={state.name} error={errors.name}
            onChange={(e) => { set('name', e.target.value); clearError('name'); }} />
          <Field label="Espécie" required maxLength={60} value={state.race} error={errors.race}
            onChange={(e) => { set('race', e.target.value); clearError('race'); }} />
          <Field label="Classe" required maxLength={60} value={state.className} error={errors.class}
            onChange={(e) => { set('className', e.target.value); clearError('class'); }} />
          <Field label="Subclasse" maxLength={60} value={state.subclass} error={errors.subclass}
            onChange={(e) => { set('subclass', e.target.value); clearError('subclass'); }} />
          <Field label="Antecedente" maxLength={60} value={state.background} error={errors.background}
            onChange={(e) => { set('background', e.target.value); clearError('background'); }} />
          <Field label="Alinhamento" maxLength={60} value={state.alignment} error={errors.alignment}
            hint="Ex.: Caótico e Neutro"
            onChange={(e) => { set('alignment', e.target.value); clearError('alignment'); }} />
          <Field label="Nível" required type="number" min={1} max={20} value={state.level} error={errors.level}
            onChange={(e) => { set('level', e.target.value); clearError('level'); }} />
          <Field label="XP" type="number" min={0} max={355000} value={state.experience} error={errors.experience}
            onChange={(e) => { set('experience', e.target.value); clearError('experience'); }} />
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Combate</legend>
        <div className={grid3}>
          <Field label="PV máximo" required type="number" min={1} max={999} value={state.hp} error={errors.hp}
            onChange={(e) => { set('hp', e.target.value); clearError('hp'); }} />
          <Field label="Classe de armadura" required type="number" min={0} max={40} value={state.ac} error={errors.ac}
            onChange={(e) => { set('ac', e.target.value); clearError('ac'); }} />
          <SelectField label="Dado de vida" value={state.hitDie} onChange={(value) => set('hitDie', value)}>
            {HIT_DICE.map((die) => <option key={die} value={die}>d{die}</option>)}
          </SelectField>
          <Field label="Deslocamento (m)" type="number" min={0} max={60} step={1.5} value={state.speed} error={errors.speed}
            onChange={(e) => { set('speed', e.target.value); clearError('speed'); }} />
          <Field label="Ataques por ação" type="number" min={1} max={8} value={state.attacksPerAction} error={errors.attacksPerAction}
            placeholder={String(classAttacksPerAction(state.className, state.subclass, Number(state.level) || 1))}
            hint={`Vazio usa a classe e o nível: ${classAttacksPerAction(state.className, state.subclass, Number(state.level) || 1)}`}
            onChange={(e) => { set('attacksPerAction', e.target.value); clearError('attacksPerAction'); }} />
          <SelectField label="Tamanho" value={state.size} onChange={(value) => set('size', value as Size)}>
            {SIZES.map((size) => <option key={size} value={size}>{SIZE_LABELS[size]}</option>)}
          </SelectField>
          <Field label="Ajuste de iniciativa" type="number" min={-10} max={10} value={state.initiativeBonus}
            error={errors.initiativeBonus} hint="Somado à Destreza (talentos, itens)"
            onChange={(e) => { set('initiativeBonus', e.target.value); clearError('initiativeBonus'); }} />
          <Field label="Ajuste de percepção passiva" type="number" min={-10} max={10} value={state.passivePerceptionBonus}
            error={errors.passivePerceptionBonus} hint="Somado a 10 + Percepção"
            onChange={(e) => { set('passivePerceptionBonus', e.target.value); clearError('passivePerceptionBonus'); }} />
        </div>
        <Check label="Usa escudo" checked={state.shield} onChange={(checked) => set('shield', checked)} />
      </fieldset>
      </fieldset>
    </SheetTabPanel>
  );
}

function AbilitiesPanel({ idPrefix, active, state, set, errors, clearError, rules }: PanelProps & { rules: CharacterInput & { expertise: readonly Skill[] } }) {
  const toggle = <T,>(list: readonly T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((entry) => entry !== item));
  return (
    <SheetTabPanel idPrefix={idPrefix} id="abilities" active={active}>
      <fieldset className={fieldset}>
        <legend>Atributos</legend>
        {errors.abilityScores && <p role="alert" className="text-small text-danger-text">{errors.abilityScores}</p>}
        <div className={abilitiesGrid}>
          {ABILITIES.map((ability) => (
            <AbilityInput
              key={ability}
              ability={ability}
              value={state.abilityScores[ability]}
              invalid={Boolean(errors.abilityScores) && !isScore(state.abilityScores[ability])}
              onChange={(value) => {
                set('abilityScores', { ...state.abilityScores, [ability]: value });
                clearError('abilityScores');
              }}
            />
          ))}
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Salvaguardas proficientes</legend>
        <div className="flex flex-wrap gap-2">
          {ABILITIES.map((ability) => (
            <label key={ability} className={checkChip}>
              <input type="checkbox" checked={state.saves.includes(ability)}
                onChange={(event) => set('saves', toggle(state.saves, ability, event.target.checked))} />
              <span>{ABILITY_LABELS[ability]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Perícias</legend>
        <p className={legendNote}>Nenhuma, proficiente ou especialista (dobro do bônus de proficiência).</p>
        {errors.expertise && <p role="alert" className="text-small text-danger-text">{errors.expertise}</p>}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-4">
          {ABILITIES.filter((ability) => SKILLS_GROUPED[ability].length > 0).map((ability) => (
            <div key={ability}>
              <p className="m-0 mb-1 text-small text-text-muted">{ABILITY_LABELS[ability]}</p>
              {SKILLS_GROUPED[ability].map((skill) => (
                <ProficiencyToggle
                  key={skill}
                  label={SKILL_LABELS[skill]}
                  detail={isScore(state.abilityScores[SKILL_ABILITIES[skill]]) ? signedBonus(skillBonus(rules, skill)) : undefined}
                  value={state.proficiency[skill]}
                  onChange={(level) => {
                    set('proficiency', { ...state.proficiency, [skill]: level });
                    clearError('expertise');
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Treinamento em equipamentos</legend>
        <div className="flex flex-wrap gap-x-4" role="group" aria-label="Treinamento em armaduras">
          {ARMOR_TRAINING.map((kind) => (
            <Check key={kind} label={ARMOR_TRAINING_LABELS[kind]} checked={state.armorTraining.includes(kind)}
              onChange={(checked) => set('armorTraining', toggle<ArmorTraining>(state.armorTraining, kind, checked))} />
          ))}
        </div>
        <div className={grid2}>
          <Field label="Armas" maxLength={200} value={state.weaponProficiencies} error={errors.weaponProficiencies}
            hint="Ex.: Armas Simples e Marciais"
            onChange={(e) => { set('weaponProficiencies', e.target.value); clearError('weaponProficiencies'); }} />
          <Field label="Ferramentas" maxLength={200} value={state.toolProficiencies} error={errors.toolProficiencies}
            hint="Ex.: Ferramentas de carpinteiro"
            onChange={(e) => { set('toolProficiencies', e.target.value); clearError('toolProficiencies'); }} />
        </div>
      </fieldset>
    </SheetTabPanel>
  );
}

function AttacksPanel({ idPrefix, active, state, set, errors, clearError }: PanelProps) {
  return (
    <SheetTabPanel idPrefix={idPrefix} id="attacks" active={active}>
      <fieldset className={fieldset}>
        <legend>Armas e truques de dano</legend>
        <AttackListEditor attacks={state.attacks} error={errors.attacks}
          onChange={(attacks) => {
            set('attacks', attacks);
            // The edited or removed attack may be the one the message was about.
            clearError('attacks');
          }} />
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Características de classe</legend>
        <Field label="Uma por linha" hint="Ex.: Fúria" value={state.featuresText} error={errors.features} asTextarea
          onChange={(e) => { set('featuresText', e.target.value); clearError('features'); }} />
      </fieldset>
      <fieldset className={fieldset}>
        <legend>Traços de espécie</legend>
        <Field label="Um por linha" hint="Ex.: Visão no Escuro" value={state.speciesTraitsText} error={errors.speciesTraits} asTextarea
          onChange={(e) => { set('speciesTraitsText', e.target.value); clearError('speciesTraits'); }} />
      </fieldset>
      <fieldset className={fieldset}>
        <legend>Talentos</legend>
        <Field label="Um por linha" hint="Ex.: Robusto" value={state.featsText} error={errors.feats} asTextarea
          onChange={(e) => { set('featsText', e.target.value); clearError('feats'); }} />
      </fieldset>
    </SheetTabPanel>
  );
}

function SpellsPanel({ idPrefix, active, state, set, errors, clearError }: PanelProps) {
  const updateSpell = (index: number, patch: Partial<FormSpell>) => {
    set('spells', state.spells.map((spell, i) => (i === index ? { ...spell, ...patch } : spell)));
    clearError('spells');
  };
  return (
    <SheetTabPanel idPrefix={idPrefix} id="spells" active={active}>
      <fieldset className={fieldset}>
        <legend>Conjuração</legend>
        <div className={grid2}>
          <SelectField label="Atributo de conjuração" value={state.spellcastingAbility}
            onChange={(value) => set('spellcastingAbility', value as Ability | '')}>
            <option value="">Não conjura</option>
            {ABILITIES.map((ability) => <option key={ability} value={ability}>{ABILITY_LABELS[ability]}</option>)}
          </SelectField>
          <Field label="Ajuste de conjuração" type="number" min={-10} max={10} value={state.spellBonus}
            error={errors.spellBonus} hint="Somado à CD e ao ataque mágico (itens)"
            onChange={(e) => { set('spellBonus', e.target.value); clearError('spellBonus'); }} />
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Espaços de magia</legend>
        {errors.spellSlotTotals && <p role="alert" className="text-small text-danger-text">{errors.spellSlotTotals}</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,112px),1fr))] gap-3">
          {SPELL_SLOT_CAPS.map((cap, circle) => {
            const total = numberValue(state.spellSlotTotals[circle] ?? '');
            return (
              <Field key={circle} label={circleLabel(circle + 1)} type="number" min={0} max={cap} hint={`até ${cap}`}
                value={state.spellSlotTotals[circle] ?? ''}
                aria-invalid={Boolean(errors.spellSlotTotals) && !(Number.isInteger(total) && total >= 0 && total <= cap)}
                onChange={(e) => {
                  set('spellSlotTotals', state.spellSlotTotals.map((value, i) => (i === circle ? e.target.value : value)));
                  clearError('spellSlotTotals');
                }} />
            );
          })}
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Truques e magias preparadas</legend>
        {errors.spells && <p role="alert" className="text-small text-danger-text">{errors.spells}</p>}
        <div className="grid gap-3">
          {state.spells.map((spell, index) => {
            const position = index + 1;
            return (
              <div key={spell.rowId} className={itemCard} role="group" aria-label={`Magia ${position}`}>
                <div className={itemHead}>
                  <span>Magia {position}</span>
                  <Button variant="ghost" type="button" aria-label={`Remover magia ${spell.name.trim() || position}`}
                    onClick={() => {
                      set('spells', state.spells.filter((_, i) => i !== index));
                      clearError('spells');
                    }}>
                    <Trash size={18} aria-hidden="true" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-start gap-3 [&>[data-slot=field]]:flex-[1_1_8rem]">
                  <SelectField className="flex-[0_0_8.5rem]!" label="Círculo" value={spell.level}
                    onChange={(value) => updateSpell(index, { level: value })}>
                    {Array.from({ length: 10 }, (_, level) => <option key={level} value={level}>{circleLabel(level)}</option>)}
                  </SelectField>
                  <Field className="flex-[3_1_14rem]!" label="Nome" maxLength={80} value={spell.name}
                    aria-invalid={Boolean(errors.spells) && spell.name.trim().length === 0}
                    onChange={(e) => updateSpell(index, { name: e.target.value })} />
                  <Field label="Tempo de conjuração" maxLength={30} value={spell.castingTime} hint="Ex.: 1 ação"
                    onChange={(e) => updateSpell(index, { castingTime: e.target.value })} />
                  <Field label="Alcance" maxLength={30} value={spell.range} hint="Ex.: 18 m"
                    onChange={(e) => updateSpell(index, { range: e.target.value })} />
                  <div className="flex flex-[1_1_100%] flex-wrap gap-x-4">
                    <Check label="Concentração" checked={spell.concentration} onChange={(checked) => updateSpell(index, { concentration: checked })} />
                    <Check label="Ritual" checked={spell.ritual} onChange={(checked) => updateSpell(index, { ritual: checked })} />
                    <Check label="Material requerido" checked={spell.material} onChange={(checked) => updateSpell(index, { material: checked })} />
                  </div>
                  <Field className="flex-[1_1_100%]!" label="Notas" maxLength={120} value={spell.notes}
                    onChange={(e) => updateSpell(index, { notes: e.target.value })} />
                </div>
              </div>
            );
          })}
          <div>
            <Button variant="secondary" type="button"
              onClick={() => set('spells', [...state.spells, { rowId: newRowId(), level: '0', name: '', castingTime: '', range: '', concentration: false, ritual: false, material: false, notes: '' }])}>
              <Plus size={18} aria-hidden="true" /> Adicionar magia
            </Button>
          </div>
        </div>
      </fieldset>
    </SheetTabPanel>
  );
}

function InventoryPanel({ idPrefix, active, state, set, errors, clearError }: PanelProps) {
  return (
    <SheetTabPanel idPrefix={idPrefix} id="inventory" active={active}>
      <fieldset className={fieldset}>
        <legend>Personalidade</legend>
        <Field label="Aparência" maxLength={1000} value={state.appearance} error={errors.appearance} asTextarea
          onChange={(e) => { set('appearance', e.target.value); clearError('appearance'); }} />
        <Field label="História e personalidade" hint="A mesa toda lê na ficha." value={state.description}
          error={errors.description} asTextarea
          onChange={(e) => { set('description', e.target.value); clearError('description'); }} />
        <Field label="Idiomas" maxLength={200} value={state.languages} error={errors.languages} hint="Ex.: Comum, Anão"
          onChange={(e) => { set('languages', e.target.value); clearError('languages'); }} />
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Equipamento</legend>
        <Field label="Um item por linha" value={state.equipment} error={errors.equipment} asTextarea
          onChange={(e) => { set('equipment', e.target.value); clearError('equipment'); }} />
        {errors.attunedItems && <p role="alert" className="text-small text-danger-text">{errors.attunedItems}</p>}
        <div className={grid3}>
          {ATTUNED_SLOTS.map((slot, position) => (
            <Field key={slot} label={`Item sintonizado ${position + 1}`} maxLength={80} value={state.attunedItems[position] ?? ''}
              onChange={(e) => {
                set('attunedItems', state.attunedItems.map((value, i) => (i === position ? e.target.value : value)));
                clearError('attunedItems');
              }} />
          ))}
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Moedas</legend>
        {errors.coins && <p role="alert" className="text-small text-danger-text">{errors.coins}</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,112px),1fr))] gap-3">
          {COINS.map((coin) => {
            const amount = numberValue(state.coins[coin]);
            return (
              <Field key={coin} label={COIN_LABELS[coin].name} type="number" min={0} max={999999} value={state.coins[coin]}
                aria-invalid={Boolean(errors.coins) && !(Number.isInteger(amount) && amount >= 0)}
                onChange={(e) => {
                  set('coins', { ...state.coins, [coin]: e.target.value });
                  clearError('coins');
                }} />
            );
          })}
        </div>
      </fieldset>
    </SheetTabPanel>
  );
}

type AvatarSource = { file: File; url: string; crop: AvatarCrop | null };

export type CharacterFormHandle = { requestClose: () => void };

/**
 * The sheet editor, reusable for creation and editing, organized in the
 * sections of the official D&D 2024 sheet. Owns the field state, the avatar
 * upload, the per-field validation and the discard guard; the dialog shell
 * stays with the consumer, which calls `requestClose` whenever Radix funnels a
 * close attempt (Escape, click outside, close button).
 */
export function CharacterForm({ campaignId, character, onSaved, onSaveError, onRequestClose, ref, readSheet = readSheetPdf }: {
  campaignId: string;
  character: CharacterSheet | null;
  onSaved: () => void;
  /** Called with the user-facing message when the save request fails. */
  onSaveError?: (message: string) => void;
  onRequestClose: () => void;
  ref?: Ref<CharacterFormHandle>;
  /** Reads an imported PDF; replaceable so stories can hold the read open. */
  readSheet?: (file: File) => Promise<SheetImportResult | null>;
}) {
  const [state, setState] = useState(() => freshState(character));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setState((current) => ({ ...current, [key]: value }));

  // A long form must not lose work to a stray Escape or click outside. The
  // snapshot is taken once, so reopening an untouched form still closes free.
  const [initialSnapshot] = useState(() => JSON.stringify(state));
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const dirty = JSON.stringify(state) !== initialSnapshot;

  const tabsId = useId();
  const [tab, setTab] = useState<FormTab>('identity');

  const [errors, setErrors] = useState<CharacterFieldErrors>({});
  const clearError = (key: keyof CharacterFieldErrors) =>
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  const tabsWithErrors = new Set(
    (Object.keys(errors) as Array<keyof CharacterFieldErrors>).filter((key) => errors[key]).map((key) => ERROR_TAB[key]),
  );

  // A rejected submit opens the first section with an error and moves focus
  // (and the scroll) to its first invalid field.
  const formRef = useRef<HTMLFormElement>(null);
  const [rejectedSubmits, setRejectedSubmits] = useState(0);
  useEffect(() => {
    if (rejectedSubmits === 0) return;
    formRef.current?.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) [aria-invalid="true"]')?.focus();
  }, [rejectedSubmits]);

  const [avatarUrl, setAvatarUrl] = useState<string | null>(character?.avatarUrl ?? null);
  // The upload only fills form state; no query lists assets, and the character
  // cache is refreshed by `save` through `onSaved`.
  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation
  const avatarUpload = useMutation({
    mutationFn: ({ file, crop }: { file: File; crop: AvatarCrop }) => api.uploadAsset(campaignId, file, crop),
    onSuccess: ({ asset }) => {
      set('avatarAssetId', asset.id);
      setAvatarUrl(asset.url);
    },
  });

  // The picked file stays in memory with its framing, so the player can
  // reframe from the original instead of cutting an already cut image.
  const [avatarSource, setAvatarSource] = useState<AvatarSource | null>(null);
  const [framing, setFraming] = useState<AvatarSource | null>(null);
  const objectUrls = useRef<string[]>([]);
  useEffect(() => {
    const urls = objectUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const pickAvatar = (file: File) => {
    const url = URL.createObjectURL(file);
    objectUrls.current.push(url);
    setFraming({ file, url, crop: null });
  };

  // While a PDF is read the fields it replaces and the submit stay closed: a
  // save would send the old values and an edit would be overwritten.
  const [importStatus, setImportStatus] = useState<SheetImportStatus>({ kind: 'idle' });
  const importing = importStatus.kind === 'reading';
  const importPdf = async (file: File) => {
    setImportStatus({ kind: 'reading' });
    try {
      const result = await readSheet(file);
      if (!result) {
        setImportStatus({ kind: 'error', message: 'Este PDF não é a ficha oficial de D&D 2024 em português.' });
        return;
      }
      // The avatar is not on the sheet, so one already sent stays.
      setState((current) => ({ ...freshState(draftFromImport(result.input)), avatarAssetId: current.avatarAssetId }));
      // What the platform would refuse is marked now, not only on submit.
      setErrors(validateCharacterInput(result.input));
      setImportStatus({ kind: 'done', fileName: file.name, warnings: result.warnings });
    } catch (error) {
      setImportStatus({
        kind: 'error',
        message: error instanceof UnreadableSheetError
          ? 'Não foi possível ler nenhum campo desta ficha.'
          : 'Não foi possível ler este arquivo como PDF.',
      });
    }
  };

  const coinFields = formCoins(state.coins, character?.coins ?? null);
  const experience = formExperience(state.experience, character?.experience ?? null);
  const buildInput = (): CharacterInput => ({
    name: state.name.trim(),
    race: state.race.trim(),
    class: state.className.trim(),
    subclass: state.subclass.trim(),
    background: state.background.trim(),
    alignment: state.alignment.trim(),
    level: Number(state.level),
    ...(experience === undefined ? {} : { experience }),
    size: state.size,
    abilityScores: Object.fromEntries(
      ABILITIES.map((ability) => [ability, Number(state.abilityScores[ability])]),
    ) as CharacterInput['abilityScores'],
    hp: Number(state.hp),
    ac: Number(state.ac),
    shield: state.shield,
    speed: numberValue(state.speed),
    attacksPerAction: state.attacksPerAction.trim() === '' ? null : Number(state.attacksPerAction),
    hitDie: Number(state.hitDie) as HitDie,
    initiativeBonus: numberValue(state.initiativeBonus),
    passivePerceptionBonus: numberValue(state.passivePerceptionBonus),
    skills: SKILLS.filter((skill) => state.proficiency[skill] !== 'none'),
    expertise: SKILLS.filter((skill) => state.proficiency[skill] === 'expert'),
    saves: state.saves,
    armorTraining: state.armorTraining,
    weaponProficiencies: state.weaponProficiencies.trim(),
    toolProficiencies: state.toolProficiencies.trim(),
    attacks: toAttackInputs(state.attacks),
    features: lines(state.featuresText),
    speciesTraits: lines(state.speciesTraitsText),
    feats: lines(state.featsText),
    spellcastingAbility: state.spellcastingAbility || null,
    spellBonus: numberValue(state.spellBonus),
    spellSlotTotals: state.spellSlotTotals.map(numberValue),
    spells: state.spells.map((spell) => ({
      level: numberValue(spell.level),
      name: spell.name.trim(),
      castingTime: spell.castingTime.trim(),
      range: spell.range.trim(),
      concentration: spell.concentration,
      ritual: spell.ritual,
      material: spell.material,
      notes: spell.notes.trim(),
    })),
    appearance: state.appearance.trim(),
    description: state.description.trim(),
    languages: state.languages.trim(),
    equipment: state.equipment.trim(),
    attunedItems: state.attunedItems.map((item) => item.trim()).filter(Boolean),
    ...coinFields,
    avatarAssetId: state.avatarAssetId,
  });

  const save = useMutation({
    mutationFn: () =>
      character
        ? api.updateCharacter(campaignId, character.id, buildInput())
        : api.createCharacter(campaignId, buildInput()),
    onSuccess: () => {
      onSaved();
      onRequestClose();
    },
    onError: (error) => onSaveError?.(errorMessage(error)),
  });

  const submit = () => {
    // Guarded here and not only on the button: Enter in a field submits too.
    if (importing) return;
    const fieldErrors = validateCharacterInput(buildInput(), character?.coins);
    const keys = (Object.keys(fieldErrors) as Array<keyof CharacterFieldErrors>).filter((key) => fieldErrors[key]);
    if (keys.length > 0) {
      setErrors(fieldErrors);
      const first = TABS.find((section) => keys.some((key) => ERROR_TAB[key] === section.id));
      if (first) setTab(first.id);
      setRejectedSubmits((count) => count + 1);
      return;
    }
    setErrors({});
    save.mutate();
  };

  // Radix funnels Cancelar, Escape and the click outside through here, so one
  // guard covers every way out of the editor.
  const requestClose = () => {
    if (dirty) setConfirmingDiscard(true);
    else onRequestClose();
  };
  useImperativeHandle(ref, () => ({ requestClose }));

  // Bonuses shown next to each skill follow what is typed, like the sheet.
  const preview = buildInput();
  const previewRules = { ...preview, expertise: preview.expertise ?? [] };

  const panelProps = { idPrefix: tabsId, state, set, errors, clearError };

  return (
    // noValidate: `required`/`min`/`max` stay for semantics, but the browser's
    // own bubble would block the submit before the per-field errors render.
    <form
      ref={formRef}
      noValidate
      className={form}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className={formTabs}>
        <SheetTabs
          tabs={TABS.map((section) => ({ ...section, hasError: tabsWithErrors.has(section.id) }))}
          active={tab}
          onChange={(id) => setTab(id as FormTab)}
          idPrefix={tabsId}
          label="Seções da ficha"
        />
      </div>

      <IdentityPanel
        {...panelProps}
        active={tab}
        avatarUrl={avatarUrl}
        uploadError={avatarUpload.isError ? errorMessage(avatarUpload.error) : null}
        onAvatarPick={pickAvatar}
        onAvatarReframe={avatarSource ? () => setFraming(avatarSource) : undefined}
        onAvatarRemove={() => {
          set('avatarAssetId', null);
          setAvatarUrl(null);
          setAvatarSource(null);
        }}
        importer={character ? undefined : <SheetImport status={importStatus} onPick={(file) => void importPdf(file)} />}
        locked={importing}
      />

      <fieldset className={lock} disabled={importing}>
        <AbilitiesPanel {...panelProps} active={tab} rules={previewRules} />

        <AttacksPanel {...panelProps} active={tab} />

        <SpellsPanel {...panelProps} active={tab} />

        <InventoryPanel {...panelProps} active={tab} />
      </fieldset>

      {/* Pinned to the bottom of the dialog: on a phone the save action has
          to stay reachable while the form scrolls under the keyboard. */}
      <FormFooter
        error={save.isError ? errorMessage(save.error) : undefined}
        confirmingDiscard={confirmingDiscard}
        onKeepEditing={() => setConfirmingDiscard(false)}
        onDiscard={onRequestClose}
        onCancel={requestClose}
        submitLabel={character ? 'Salvar alterações' : 'Criar personagem'}
        pending={save.isPending || avatarUpload.isPending}
        busyMessage={importing ? 'Importando ficha…' : undefined}
      />

      <AvatarCropDialog
        src={framing?.url ?? null}
        initialCrop={framing?.crop}
        onCancel={() => setFraming(null)}
        onConfirm={(crop) => {
          if (!framing) return;
          const source = { ...framing, crop };
          avatarUpload.mutate(source, { onSuccess: () => setAvatarSource(source) });
          setFraming(null);
        }}
      />
    </form>
  );
}
