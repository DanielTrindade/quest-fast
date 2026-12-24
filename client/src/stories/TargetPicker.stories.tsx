import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { TargetPicker, type TargetAreaControl, type TargetOption } from '../components/TargetPicker';
import { masterCombatants, playerCombatants } from './fixtures/encounters';

const meta = {
  title: 'Componentes/TargetPicker',
  component: TargetPicker,
  args: {
    name: 'Hazin Dan',
    targets: masterCombatants.filter((combatant) => combatant.id !== 'c-hazin'),
    value: [],
    onChange: fn(),
  },
  // The list is controlled: the frame keeps the ticks so a story can tick several.
  render: function Controlled(args) {
    const [value, setValue] = useState(args.value);
    return (
      <TargetPicker {...args} value={value} onChange={(ids) => {
        setValue(ids);
        args.onChange(ids);
      }} />
    );
  },
  decorators: [(Story) => <div style={{ maxWidth: 420 }}><Story /></div>],
} satisfies Meta<typeof TargetPicker>;
export default meta;
type Story = StoryObj<typeof meta>;

function firstTheme(canvasElement: HTMLElement) {
  const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
  return within(region!);
}

/** The master reads every number, the hidden bandit included, and ticks an area's targets. */
export const Mestre: Story = {
  play: async ({ canvasElement, args }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const list = within(within(region!).getByRole('group', { name: 'Alvos de Hazin Dan' }));
    await expect(list.getByRole('checkbox', { name: 'Goblin 2 — 3/7 PV' })).toBeInTheDocument();
    await expect(list.getByRole('checkbox', { name: 'Goblin 3 — Derrotado' })).toBeInTheDocument();
    await userEvent.click(list.getByRole('checkbox', { name: 'Goblin 2 — 3/7 PV' }));
    await expect(args.onChange).toHaveBeenLastCalledWith(['g2']);
    await userEvent.click(list.getByRole('checkbox', { name: /^Goblin 1/ }));
    await expect(args.onChange).toHaveBeenLastCalledWith(['g2', 'g1']);
    await expect(list.getByText('2 alvos: só uma salvaguarda em área usa mais de um.')).toBeVisible();
    await userEvent.click(list.getByRole('checkbox', { name: 'Goblin 2 — 3/7 PV' }));
    await expect(args.onChange).toHaveBeenLastCalledWith(['g1']);
  },
};

/** A player reads monsters by their band, and allies by their numbers. */
export const Jogador: Story = {
  args: { targets: playerCombatants.filter((combatant) => combatant.id !== 'c-hazin') },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const list = within(region!);
    await expect(list.getByRole('checkbox', { name: 'Goblin 2 — Muito ferido' })).toBeInTheDocument();
    await expect(list.getByRole('checkbox', { name: 'Lyra Ventoclaro — 27/27 PV' })).toBeInTheDocument();
    await expect(list.queryByRole('checkbox', { name: /Bandido/ })).toBeNull();
  },
};

export const SemAlvos: Story = { name: 'Sem alvos', args: { targets: [] } };

const choices: TargetAreaControl['choices'] = [
  { id: 'reference', label: 'Esfera de 6 m — referência recente' },
  { id: 'area:teia', label: 'Teia — Cubo de 6 m' },
];

/** A recent reference or a scene area is chosen and applied explicitly; choosing alone changes nothing. */
export const AreaDisponivel: Story = {
  name: 'Com área disponível',
  args: {
    area: { choices, gridEnabled: true, applied: null, onApply: fn() },
  },
  play: async ({ canvasElement, args }) => {
    const list = firstTheme(canvasElement);
    await expect(list.getByLabelText('Pré-selecionar pela área')).toHaveValue('reference');
    await expect(list.getByText('Sem alvo.')).toBeVisible();
    await userEvent.selectOptions(list.getByLabelText('Pré-selecionar pela área'), 'area:teia');
    await expect(args.area?.onApply).not.toHaveBeenCalled();
    await userEvent.click(list.getByRole('button', { name: 'Aplicar área aos alvos' }));
    await expect(args.area?.onApply).toHaveBeenLastCalledWith('area:teia');
  },
};

/** The area preselected the targets, and the attacker can still take out and put in targets by hand. */
export const AreaPreSelecionada: Story = {
  name: 'Área pré-selecionada',
  args: {
    value: ['g1', 'g2'],
    area: {
      choices,
      gridEnabled: true,
      applied: { templateName: 'Bola de Fogo', total: 2, selected: 2 },
      onApply: fn(),
    },
  },
  play: async ({ canvasElement, args }) => {
    const list = firstTheme(canvasElement);
    await expect(list.getByText('"Bola de Fogo" pré-selecionou 2 alvos.')).toBeVisible();
    await expect(list.getByRole('checkbox', { name: /^Goblin 1 —/ })).toBeChecked();
    await expect(list.getByRole('checkbox', { name: /^Goblin 2 —/ })).toBeChecked();
    await userEvent.click(list.getByRole('checkbox', { name: /^Goblin 1 —/ }));
    await expect(args.onChange).toHaveBeenLastCalledWith(['g2']);
    await userEvent.click(list.getByRole('checkbox', { name: /^Lyra/ }));
    await expect(args.onChange).toHaveBeenLastCalledWith(['g2', 'c-lyra']);
    await userEvent.click(list.getByRole('button', { name: 'Aplicar área aos alvos' }));
    await expect(args.area?.onApply).toHaveBeenLastCalledWith('reference');
  },
};

const manyTargets: TargetOption[] = Array.from({ length: 24 }, (_, index) => ({
  id: `m-${index + 1}`,
  characterId: null,
  name: `Goblin ${index + 1}`,
  healthBand: 'unhurt',
  hpCurrent: 7,
  hpMax: 7,
  defeated: false,
}));
const twentyIds = manyTargets.slice(0, 20).map((target) => target.id);

/** Above 20 the first ones in initiative order are preselected, with the visible total in the warning. */
export const AcimaDeVinte: Story = {
  name: 'Acima de 20 alvos',
  args: {
    targets: manyTargets,
    value: twentyIds,
    area: {
      choices: [{ id: 'reference', label: 'Esfera de 9 m — referência recente' }],
      gridEnabled: true,
      applied: { templateName: 'Referência recente (Esfera de 9 m)', total: 24, selected: 20 },
      hitIds: manyTargets.slice(0, 24).map((target) => target.id),
      onApply: fn(),
    },
  },
  play: async ({ canvasElement, args }) => {
    const list = firstTheme(canvasElement);
    await expect(list.getByText('"Referência recente (Esfera de 9 m)" atinge 24 combatentes visíveis. O limite é de 20 alvos, então os 20 primeiros pela iniciativa foram pré-selecionados. Para trocar, desmarque um e marque outro com "na área".')).toBeVisible();
    await expect(list.getByRole('checkbox', { name: /^Goblin 20 —/ })).toBeChecked();
    await expect(list.getByRole('checkbox', { name: /^Goblin 21 —.*na área$/ })).toBeDisabled();
    await userEvent.click(list.getByRole('checkbox', { name: /^Goblin 1 —/ }));
    await expect(args.onChange).toHaveBeenLastCalledWith(twentyIds.slice(1));
    await expect(list.getByRole('checkbox', { name: /^Goblin 21 —/ })).toBeEnabled();
    await userEvent.click(list.getByRole('checkbox', { name: /^Goblin 21 —/ }));
    await expect(args.onChange).toHaveBeenLastCalledWith([...twentyIds.slice(1), 'm-21']);
    await expect(list.getByText('Limite de 20 alvos: tire um para escolher outro.')).toBeVisible();
  },
};

/** A map without a grid keeps the manual selection and says so. */
export const SemGrid: Story = {
  name: 'Sem grid',
  args: {
    area: { choices, gridEnabled: false, applied: null, onApply: fn() },
  },
  play: async ({ canvasElement, args }) => {
    const list = firstTheme(canvasElement);
    await expect(list.getByText('O mapa está sem grid: marque os alvos à mão.')).toBeVisible();
    await expect(list.queryByRole('button', { name: 'Aplicar área aos alvos' })).toBeNull();
    await userEvent.click(list.getByRole('checkbox', { name: /^Goblin 2 —/ }));
    await expect(args.onChange).toHaveBeenLastCalledWith(['g2']);
  },
};

/** No reference drawn and no area on the scene: the picker explains how to get one. */
export const SemAreaNaCena: Story = {
  name: 'Sem área na cena',
  args: {
    area: { choices: [], gridEnabled: true, applied: null, onApply: fn() },
  },
  play: async ({ canvasElement }) => {
    const list = firstTheme(canvasElement);
    await expect(list.getByText('Desenhe uma área de referência no mapa ou escolha uma área da cena para pré-selecionar os alvos.')).toBeVisible();
  },
};
