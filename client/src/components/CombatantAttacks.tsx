import { useContext, useId, useState } from 'react';
import { EyeSlash } from '@phosphor-icons/react';
import { attackSpend, spendTurn, type Attack, type AttackCost, type RollMode, type TurnView } from '@quest-fast/shared';
import { useRangeToggle } from '../hooks/useRangeToggle';
import { AreaTargetContext, type AreaTargetChannel } from '../lib/area-target-context';
import { applyAreaTemplate, areaTemplateChoices, attackerKey, type AreaTargetApplication, type AreaTargetReference, type AreaTargetScene } from '../lib/area-targets';
import type { RangeOwner } from '../lib/attack-range-context';
import { contentKeys } from '../lib/content-keys';
import { AttackCard } from './AttackCard';
import { RollModeControl } from './RollModeControl';
import { TargetPicker, type TargetAreaControl, type TargetOption } from './TargetPicker';
import { checkLabel } from './ui/segmented';

export type AttackOptions = { targetIds: string[]; mode: RollMode; secret: boolean };

/**
 * Why a row cannot be used now, in the server's words: an attack roll with
 * more than one target, or a turn with nothing left for it. Null when it can,
 * or when the turn is not shown.
 */
function refusalOf(attack: Attack, targets: number, turn: TurnView | null, ownTurn: boolean): string | null {
  if (attack.kind === 'attack' && targets > 1) return 'Um ataque com rolagem de acerto tem um alvo só.';
  return turnRefusal(turn, attack.cost, ownTurn);
}

function turnRefusal(turn: TurnView | null, cost: AttackCost, ownTurn: boolean): string | null {
  if (!turn) return null;
  const spent = spendTurn(turn, attackSpend(cost, ownTurn), turn.attacksPerAction);
  return spent.ok ? null : spent.error;
}

function areaControlFor({ attacks, channel, owner, scene, reference, targets, applied, hitIds }: {
  attacks: Attack[];
  channel: AreaTargetChannel | null;
  owner: RangeOwner | null;
  scene: AreaTargetScene | null;
  reference: AreaTargetReference | null;
  targets: TargetOption[];
  applied: AreaTargetApplication | null;
  hitIds: readonly string[] | undefined;
}): TargetAreaControl | undefined {
  if (!channel || !owner || !scene || !attacks.some((attack) => attack.kind === 'save')) return undefined;
  const choices = areaTemplateChoices(scene, reference);
  return {
    choices: choices.map(({ id, label }) => ({ id, label })),
    gridEnabled: scene.grid.enabled,
    applied,
    hitIds,
    onApply: (choiceId) => {
      const choice = choices.find((candidate) => candidate.id === choiceId);
      if (!choice) return;
      const result = applyAreaTemplate(choice, scene, targets, owner);
      channel.applyArea(attackerKey(owner), result.targetIds, {
        templateName: choice.name,
        total: result.total,
        selected: result.targetIds.length,
      }, result.hitIds);
    },
  };
}

/**
 * One combatant's attacks during the fight: a target, the roll mode and, for
 * the master, whether the roll is secret, shared by every attack below. It
 * only asks: the server rolls, compares with the AC and leaves the damage
 * for the master to apply.
 */
export function CombatantAttacks({ name, owner = null, attacks, targets, turn = null, active = false, master = false, defaultSecret = false, pending = false, onAttack }: {
  /** Who attacks: names the controls for screen readers. */
  name: string;
  /** Whose token the range is drawn around, in the Mesa; without it no row offers "Ver alcance". */
  owner?: RangeOwner | null;
  attacks: Attack[];
  /** Everyone else this viewer sees. */
  targets: TargetOption[];
  /** What is left of its turn, when this viewer sees it: a row it cannot pay for is off. */
  turn?: TurnView | null;
  /** Its own turn: out of it, any row spends the reaction. */
  active?: boolean;
  /** Only the master may roll in secret. */
  master?: boolean;
  /** A monster attacks in secret unless the master says otherwise. */
  defaultSecret?: boolean;
  pending?: boolean;
  onAttack: (attackIndex: number, options: AttackOptions) => void;
}) {
  const id = useId();
  const channel = useContext(AreaTargetContext);
  const ownerKey = owner ? attackerKey(owner) : null;
  const shared = channel && ownerKey ? channel.selections[ownerKey] : undefined;
  const [localTargetIds, setLocalTargetIds] = useState<string[]>([]);
  const targetIds = channel && ownerKey ? shared?.targetIds ?? [] : localTargetIds;
  const setTargetIds = (next: string[]) => {
    if (channel && ownerKey) channel.setSelection(ownerKey, next);
    else setLocalTargetIds(next);
  };
  const [mode, setMode] = useState<RollMode>('normal');
  const [secret, setSecret] = useState(defaultSecret);
  const ranges = useRangeToggle(owner);
  const scene = channel?.scene ?? null;
  const reference = channel?.reference ?? null;
  const area = areaControlFor({ attacks, channel, owner, scene, reference, targets, applied: shared?.applied ?? null, hitIds: shared?.hitIds });

  if (attacks.length === 0) {
    return <p className="m-0 text-small text-text-secondary">Sem ataques cadastrados: use os dados livres.</p>;
  }
  // A target that left the fight is no longer offered.
  const present = new Set(targets.map((candidate) => candidate.id));
  const chosen = targetIds.filter((id) => present.has(id));
  return (
    <fieldset disabled={pending} className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 border-0 p-0">
      <legend className="sr-only">Ataques de {name}</legend>
      <TargetPicker name={name} targets={targets} value={chosen} onChange={setTargetIds} area={area} />
      <RollModeControl value={mode} onChange={setMode} disabled={pending} name={`${id}-mode`} label={`Tipo de rolagem dos ataques de ${name}`} />
      {master && (
        <label className={checkLabel}>
          <input type="checkbox" checked={secret} onChange={(event) => setSecret(event.target.checked)} />
          <EyeSlash size={16} aria-hidden="true" />
          <span>Atacar em segredo (só você vê)</span>
        </label>
      )}
      <ul className="m-0 grid list-none gap-2 p-0" aria-label={`Ataques de ${name}`}>
        {/* Attacks have no id; the server takes the position in the sheet. */}
        {contentKeys(attacks).map(({ item: attack, key }, index) => (
          <li key={key} className="min-w-0">
            <AttackCard {...attack} disabled={pending} refusal={refusalOf(attack, chosen.length, turn, active)}
              rangeToggle={ranges.offer(`${index}:${attack.name}`, attack.range)}
              onRoll={() => {
                ranges.clear();
                onAttack(index, {
                targetIds: chosen,
                // Advantage belongs to an attack roll; a save has none.
                  mode: attack.kind === 'save' ? 'normal' : mode,
                  secret: master && secret,
                });
              }} />
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
