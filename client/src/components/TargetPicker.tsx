import { useState } from 'react';
import { COMBAT_LIMITS, type CombatantView } from '@quest-fast/shared';
import type { AreaTargetApplication } from '../lib/area-targets';
import { HEALTH_BAND_LABELS } from '../lib/combat-labels';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { SelectField } from './SelectField';
import { checkLabel } from './ui/segmented';

export type TargetOption = Pick<CombatantView, 'id' | 'characterId' | 'name' | 'healthBand' | 'hpCurrent' | 'hpMax' | 'defeated'>;

export type TargetAreaChoice = { id: string; label: string };

export type TargetAreaControl = {
  choices: readonly TargetAreaChoice[];
  /** False on a map without a grid: the selection stays manual. */
  gridEnabled: boolean;
  applied: AreaTargetApplication | null;
  /** Everyone the area hit, when over the cap: marked in the list so the player may swap targets. */
  hitIds?: readonly string[];
  onApply: (choiceId: string) => void;
};

/** "3/7 PV" for whoever sees the numbers, "Muito ferido" otherwise. */
function stateLabel(target: TargetOption): string {
  if (target.defeated) return HEALTH_BAND_LABELS.defeated;
  return target.hpCurrent !== null && target.hpMax !== null ? `${target.hpCurrent}/${target.hpMax} PV` : HEALTH_BAND_LABELS[target.healthBand];
}

function areaNotice({ templateName, total, selected }: AreaTargetApplication): { text: string; warning: boolean } {
  const limit = COMBAT_LIMITS.attackTargets;
  const name = `"${templateName}"`;
  if (total === 0) return { text: `${name} não atinge nenhum combatente visível.`, warning: false };
  if (total > limit) {
    return {
      text: `${name} atinge ${total} combatentes visíveis. O limite é de ${limit} alvos, então os ${limit} primeiros pela iniciativa foram pré-selecionados. Para trocar, desmarque um e marque outro com "na área".`,
      warning: true,
    };
  }
  const count = selected === 1 ? '1 alvo' : `${selected} alvos`;
  return { text: `${name} pré-selecionou ${count}.`, warning: false };
}

/** The explicit apply: a reference template or a persistent area never changes the ticks on its own. */
function AreaPreselection({ area }: { area: TargetAreaControl }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const currentId = area.choices.some((choice) => choice.id === selectedId) ? selectedId! : area.choices[0]?.id ?? '';
  const notice = area.applied ? areaNotice(area.applied) : null;
  return (
    <div className="grid min-w-0 gap-2 rounded-control border border-border bg-background p-3">
      {!area.gridEnabled ? (
        <p className="m-0 text-small text-text-secondary">O mapa está sem grid: marque os alvos à mão.</p>
      ) : area.choices.length === 0 ? (
        <p className="m-0 text-small text-text-secondary">Desenhe uma área de referência no mapa ou escolha uma área da cena para pré-selecionar os alvos.</p>
      ) : (
        <>
          <SelectField label="Pré-selecionar pela área" value={currentId} onChange={setSelectedId}
            hint="Os alvos atingidos vêm marcados; ajuste à mão depois.">
            {area.choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
          </SelectField>
          <div>
            <Button variant="secondary" onClick={() => area.onApply(currentId)}>Aplicar área aos alvos</Button>
          </div>
        </>
      )}
      {notice && (
        <p role="status" className={cn('m-0 text-small [overflow-wrap:anywhere]', notice.warning ? 'text-danger-text' : 'text-text-secondary')}>
          {notice.text}
        </p>
      )}
    </div>
  );
}

/**
 * Who an attack is aimed at, from the combatants this viewer sees. None is
 * for cover, or a target the app does not know about. An attack roll takes
 * one; a save row (an area: Bola de Fogo) takes as many as it reaches.
 */
export function TargetPicker({ name, targets, value, onChange, area }: {
  /** Who attacks: names the group for screen readers. */
  name: string;
  targets: TargetOption[];
  /** The chosen targets' ids, in the order they were ticked. */
  value: string[];
  onChange: (targetIds: string[]) => void;
  /** The area templates the attacker may apply; without it the list is only manual. */
  area?: TargetAreaControl;
}) {
  const chosen = new Set(value);
  const inArea = new Set(area?.hitIds);
  const limit = COMBAT_LIMITS.attackTargets;
  const atLimit = value.length >= limit;
  const toggle = (id: string, checked: boolean) => {
    if (checked && atLimit) return;
    onChange(checked ? [...value, id] : value.filter((ticked) => ticked !== id));
  };
  return (
    <fieldset className="m-0 grid min-w-0 gap-1 border-0 p-0">
      <legend className="mb-1 text-small font-semibold text-text-secondary">Alvos de {name}</legend>
      {area && <AreaPreselection area={area} />}
      {targets.length === 0 ? (
        <p className="m-0 text-small text-text-secondary">Ninguém mais no combate.</p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,12rem),1fr))] gap-x-4 p-0">
          {targets.map((target) => (
            <li key={target.id} className="min-w-0">
              <label className={checkLabel}>
                <input type="checkbox" checked={chosen.has(target.id)}
                  disabled={!chosen.has(target.id) && atLimit}
                  onChange={(event) => toggle(target.id, event.target.checked)} />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="text-foreground">{target.name}</span> — {stateLabel(target)}{inArea.has(target.id) && ' · na área'}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="m-0 text-small text-text-secondary">
        {value.length === 0 ? 'Sem alvo.' : value.length === 1 ? '1 alvo.' : `${value.length} alvos: só uma salvaguarda em área usa mais de um.`}
      </p>
      {atLimit && <p className="m-0 text-small text-text-secondary">Limite de {limit} alvos: tire um para escolher outro.</p>}
    </fieldset>
  );
}
