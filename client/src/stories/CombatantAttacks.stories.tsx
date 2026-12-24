import { useMemo, useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { GridSettings, TokenView } from '@quest-fast/shared';
import { expect, fn, userEvent, within } from 'storybook/test';
import { CombatantAttacks } from '../components/CombatantAttacks';
import { AreaTargetContext, editedSelection, type AreaTargetChannel, type AreaTargetSelection } from '../lib/area-target-context';
import type { AreaTargetReference, AreaTargetScene } from '../lib/area-targets';
import { AttackRangeContext, sameOwner, type ShownAttackRange } from '../lib/attack-range-context';
import { masterCombatants, playerCombatants } from './fixtures/encounters';

const goblin = masterCombatants.find((combatant) => combatant.id === 'g1')!;
const hazin = playerCombatants.find((combatant) => combatant.id === 'c-hazin')!;

const meta = {
  title: 'Componentes/CombatantAttacks',
  component: CombatantAttacks,
  args: {
    name: 'Goblin 1',
    attacks: goblin.attacks,
    targets: masterCombatants.filter((combatant) => combatant.id !== 'g1'),
    master: true,
    defaultSecret: true,
    onAttack: fn(),
  },
  decorators: [(Story) => <div style={{ maxWidth: 560 }}><Story /></div>],
} satisfies Meta<typeof CombatantAttacks>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A monster attacks in secret unless the master unticks it. */
export const MestreComMonstro: Story = {
  name: 'Mestre com monstro',
  play: async ({ canvasElement, args }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const panel = within(region!);
    await expect(panel.getByRole('checkbox', { name: /Atacar em segredo/ })).toBeChecked();
    await userEvent.click(within(panel.getByRole('group', { name: 'Alvos de Goblin 1' })).getByRole('checkbox', { name: /^Hazin Dan —/ }));
    await userEvent.click(panel.getByRole('radio', { name: 'Vantagem' }));
    await userEvent.click(panel.getByRole('button', { name: 'Atacar com Cimitarra' }));
    await expect(args.onAttack).toHaveBeenCalledWith(0, { targetIds: ['c-hazin'], mode: 'advantage', secret: true });
  },
};

/** A player attacks with their own character, never in secret. */
export const JogadorComPersonagem: Story = {
  name: 'Jogador com personagem',
  args: {
    name: 'Hazin Dan',
    attacks: hazin.attacks,
    targets: playerCombatants.filter((combatant) => combatant.id !== 'c-hazin'),
    master: false,
    defaultSecret: false,
  },
  play: async ({ canvasElement, args }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const panel = within(region!);
    await expect(panel.queryByRole('checkbox', { name: /Atacar em segredo/ })).toBeNull();
    // A save has no attack roll: the mode does not travel with it.
    await userEvent.click(panel.getByRole('radio', { name: 'Desvantagem' }));
    await userEvent.click(panel.getByRole('button', { name: 'Rolar dano de Sopro de fogo' }));
    await expect(args.onAttack).toHaveBeenCalledWith(1, { targetIds: [], mode: 'normal', secret: false });
  },
};

/** The Mesa's range channel, with every attacker on the map. */
function OnTheMap({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<ShownAttackRange | null>(null);
  const channel = {
    shown,
    show: setShown,
    clear: (owner: ShownAttackRange['owner']) => setShown((current) => (current && sameOwner(current.owner, owner) ? null : current)),
    onMap: () => true,
  };
  return <AttackRangeContext value={channel}>{children}</AttackRangeContext>;
}

const areaGrid: GridSettings = { enabled: true, cellSize: 10, offsetX: 0, offsetY: 0, snap: true, opacity: 0.6 };

function areaToken(id: string, name: string, x: number, y: number, fields: Partial<TokenView> & Pick<TokenView, 'kind'>): TokenView {
  return {
    id, name, size: 'medium', avatarUrl: null, vitality: 'up', initials: name.slice(0, 1), characterId: null,
    combatantId: null, encounterId: null, statblockId: null, ownerId: null, hidden: false, combatantHidden: false,
    movingBy: null, reach: null, ...fields, x, y,
  };
}

const areaTokens: TokenView[] = [
  areaToken('hazin-token', 'Hazin Dan', 5, 5, { kind: 'character', characterId: 'hazin' }),
  areaToken('g1-token', 'Goblin 1', 15, 5, { kind: 'combatant', combatantId: 'g1' }),
  areaToken('g2-token', 'Goblin 2', 25, 5, { kind: 'combatant', combatantId: 'g2' }),
  areaToken('g3-token', 'Goblin 3', 15, 15, { kind: 'combatant', combatantId: 'g3', vitality: 'defeated' }),
  areaToken('lyra-token', 'Lyra', 35, 5, { kind: 'character', characterId: 'lyra' }),
];

const areaScene: AreaTargetScene = {
  id: 's-area',
  grid: areaGrid,
  mapWidth: 100,
  mapHeight: 100,
  tokens: areaTokens,
  areas: [{
    id: 'teia', name: 'Teia', shape: 'cube', size: 3, width: 1.5, x: 0, y: 0, angle: 0,
    tint: 'slate', createdBy: { userId: 'lia', name: 'Lia' }, hidden: false, anchorTokenId: null,
  }],
};

const areaReference: AreaTargetReference = {
  sceneId: 's-area',
  geometry: { shape: 'cube', size: 4.5, width: 1.5, x: 0, y: 0, angle: 0 },
  mapWidth: 100,
  mapHeight: 100,
};

function WithAreaTargets({ children }: { children: ReactNode }) {
  const [selections, setSelections] = useState<Readonly<Record<string, AreaTargetSelection>>>({});
  const channel = useMemo<AreaTargetChannel>(() => ({
    reference: areaReference,
    rememberReference: () => {},
    scene: areaScene,
    selections,
    setSelection: (key, targetIds) => setSelections((current) => ({ ...current, [key]: editedSelection(current[key], targetIds) })),
    applyArea: (key, targetIds, applied, hitIds) => setSelections((current) => ({ ...current, [key]: { targetIds, applied, hitIds } })),
  }), [selections]);
  return <AreaTargetContext value={channel}>{children}</AreaTargetContext>;
}

/**
 * In the Mesa, a row with a range the map can draw offers "Ver alcance";
 * attacking puts the range away.
 */
export const VerAlcanceNoMapa: Story = {
  name: 'Ver alcance no mapa',
  args: { owner: { characterId: null, combatantId: 'g1' } },
  decorators: [(Story) => <OnTheMap><Story /></OnTheMap>],
  play: async ({ canvasElement, args }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const panel = within(region!);
    await userEvent.click(panel.getByRole('button', { name: 'Ver alcance de Arco curto no mapa' }));
    await expect(panel.getByRole('button', { name: 'Ocultar alcance de Arco curto no mapa' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(panel.getByRole('button', { name: 'Atacar com Arco curto' }));
    await expect(args.onAttack).toHaveBeenCalled();
    await expect(panel.getByRole('button', { name: 'Ver alcance de Arco curto no mapa' })).toHaveAttribute('aria-pressed', 'false');
  },
};

export const Enviando: Story = { args: { pending: true } };

export const SemAtaques: Story = { name: 'Sem ataques', args: { name: 'Bandido', attacks: [] } };

/**
 * On its turn, Hazin has spent the action: the Attack action row and the
 * spell are off and say why; the off-hand axe still has the bonus action.
 */
export const TurnoGasto: Story = {
  name: 'Turno com a ação gasta',
  args: {
    name: 'Hazin Dan',
    attacks: [
      ...hazin.attacks,
      { kind: 'attack', cost: 'bonusAction', name: 'Machadinha (mão inábil)', bonus: 7, damage: '1d6', damageType: 'Cortante', notes: 'Leve', range: '1,5 m' },
    ],
    targets: playerCombatants.filter((combatant) => combatant.id !== 'c-hazin'),
    master: false,
    defaultSecret: false,
    active: true,
    turn: {
      actionUsed: true, bonusActionUsed: false, reactionUsed: false, attacksLeft: 0, extraActions: 0, dashes: 0, movementUsed: 0,
      speed: 9, movementLeft: 9, attacksPerAction: 2,
    },
  },
  play: async ({ canvasElement, args }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const panel = within(region!);
    await expect(panel.getByRole('button', { name: 'Atacar com Machado Grande' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Rolar dano de Sopro de fogo' })).toBeDisabled();
    await expect(panel.getAllByText('Não há ataque nem ação sobrando neste turno.')[0]).toBeVisible();
    await expect(panel.getByText('Ação bônus')).toBeVisible();
    await userEvent.click(panel.getByRole('button', { name: 'Atacar com Machadinha (mão inábil)' }));
    await expect(args.onAttack).toHaveBeenCalledWith(2, { targetIds: [], mode: 'normal', secret: false });
  },
};

/**
 * Two targets ticked: the breath (a save) reaches both, the axe (an attack
 * roll) takes one target and says so.
 */
export const VariosAlvos: Story = {
  name: 'Vários alvos (área)',
  args: {
    name: 'Hazin Dan',
    attacks: hazin.attacks,
    targets: playerCombatants.filter((combatant) => combatant.id !== 'c-hazin'),
    master: false,
    defaultSecret: false,
  },
  play: async ({ canvasElement, args }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const panel = within(region!);
    const targets = within(panel.getByRole('group', { name: 'Alvos de Hazin Dan' }));
    await userEvent.click(targets.getByRole('checkbox', { name: /^Goblin 1 —/ }));
    await userEvent.click(targets.getByRole('checkbox', { name: /^Goblin 2 —/ }));
    await expect(panel.getByRole('button', { name: 'Atacar com Machado Grande' })).toBeDisabled();
    await expect(panel.getByText('Um ataque com rolagem de acerto tem um alvo só.')).toBeVisible();
    await userEvent.click(panel.getByRole('button', { name: 'Rolar dano de Sopro de fogo' }));
    await expect(args.onAttack).toHaveBeenCalledWith(1, { targetIds: ['g1', 'g2'], mode: 'normal', secret: false });
  },
};

/**
 * A save attack with a reference and a persistent area: neither changes the
 * ticks until applied; applying replaces the selection and its notice, and a
 * manual edit stays until the next explicit apply and clears the notice. The
 * attacker and the defeated goblin are left out; an ally is included when the
 * area reaches it.
 */
export const AreaPreSelecionaAlvos: Story = {
  name: 'Área pré-seleciona alvos',
  args: {
    name: 'Hazin Dan',
    attacks: hazin.attacks,
    targets: playerCombatants.filter((combatant) => combatant.id !== 'c-hazin'),
    owner: { characterId: 'hazin', combatantId: 'c-hazin' },
    master: false,
    defaultSecret: false,
  },
  decorators: [(Story) => <WithAreaTargets><Story /></WithAreaTargets>],
  play: async ({ canvasElement, args }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const panel = within(region!);
    const targets = within(panel.getByRole('group', { name: 'Alvos de Hazin Dan' }));
    const g1 = targets.getByRole('checkbox', { name: /^Goblin 1 —/ });
    const g2 = targets.getByRole('checkbox', { name: /^Goblin 2 —/ });
    await expect(g1).not.toBeChecked();
    await expect(g2).not.toBeChecked();

    await userEvent.selectOptions(targets.getByLabelText('Pré-selecionar pela área'), 'area:teia');
    await expect(g1).not.toBeChecked();
    await userEvent.click(targets.getByRole('button', { name: 'Aplicar área aos alvos' }));
    await expect(g1).toBeChecked();
    await expect(g2).not.toBeChecked();
    await expect(targets.getByText('"Teia" pré-selecionou 1 alvo.')).toBeVisible();

    await userEvent.selectOptions(targets.getByLabelText('Pré-selecionar pela área'), 'reference');
    await userEvent.click(targets.getByRole('button', { name: 'Aplicar área aos alvos' }));
    await expect(g1).toBeChecked();
    await expect(g2).toBeChecked();
    await expect(targets.getByText('"Referência recente (Cubo de 4,5 m)" pré-selecionou 2 alvos.')).toBeVisible();
    await expect(targets.getByRole('checkbox', { name: /^Lyra/ })).not.toBeChecked();
    await expect(targets.getByRole('checkbox', { name: /^Goblin 3 —/ })).not.toBeChecked();
    await expect(args.onAttack).not.toHaveBeenCalled();

    await userEvent.click(g1);
    await expect(g1).not.toBeChecked();
    await expect(targets.queryByText('"Referência recente (Cubo de 4,5 m)" pré-selecionou 2 alvos.')).toBeNull();
    await userEvent.click(targets.getByRole('button', { name: 'Aplicar área aos alvos' }));
    await expect(g1).toBeChecked();
    await expect(targets.getByText('"Referência recente (Cubo de 4,5 m)" pré-selecionou 2 alvos.')).toBeVisible();
    await expect(args.onAttack).not.toHaveBeenCalled();
    await userEvent.click(panel.getByRole('button', { name: 'Rolar dano de Sopro de fogo' }));
    await expect(args.onAttack).toHaveBeenCalledWith(1, { targetIds: ['g1', 'g2'], mode: 'normal', secret: false });
  },
};
