import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SheetInventory } from '../components/SheetInventory';
import { Surface } from '../components/Surface';
import { chestCoins, inventoryItems } from './fixtures/inventory';

const meta = {
  title: 'Componentes/Inventário na ficha',
  component: SheetInventory,
  args: {
    characterName: 'Hazin Dan',
    characterId: 'hazin',
    items: inventoryItems,
    chestCoins,
    editable: true,
    onMoveItem: fn(),
    onTransferCoins: fn(),
  },
  decorators: [(Story) => (
    <div style={{ maxWidth: 760 }}>
      <Surface variant="sheet"><Story /></Surface>
    </div>
  )],
} satisfies Meta<typeof SheetInventory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Dono: Story = {
  play: async ({ canvasElement }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const page = within(region);
      await expect(page.getByRole('heading', { name: 'Inventário do grupo' })).toBeVisible();
      await expect(page.getByText('Machado Grande Hetto')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Mover para o baú' })).toBeVisible();
      await expect(page.getAllByRole('button', { name: 'Pegar para a ficha' })).toHaveLength(2);
      await userEvent.type(page.getByLabelText('Ouro (PO) a mover'), '5');
      await expect(page.getByRole('button', { name: 'Levar para a ficha' })).toBeEnabled();
      await userEvent.click(page.getByRole('button', { name: 'Levar para a ficha' }));
    }
  },
};

export const Consulta: Story = {
  args: { editable: false },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region);
    await expect(page.getByText('Machado Grande Hetto')).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Mover para o baú' })).toBeNull();
    await expect(page.queryByText('Moedas no baú do grupo')).toBeNull();
  },
};

export const SemItensNaFicha: Story = {
  args: { editable: false, items: [] },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    await expect(within(region).queryByRole('heading', { name: 'Inventário do grupo' })).toBeNull();
  },
};

export const Pendente: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region);
    await expect(page.getByRole('button', { name: 'Mover para o baú' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Levar para a ficha' })).toBeDisabled();
  },
};

export const Erro: Story = {
  args: { error: 'Saldo insuficiente de ouro (PO).' },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    await expect(within(region).getByRole('alert')).toHaveTextContent('Saldo insuficiente de ouro (PO).');
  },
};

export const PiorCaso: Story = {
  args: {
    characterName: 'Hazin Dan, o machado que atravessou as Planícies de Cinza',
    items: [
      { id: 'long', characterId: 'hazin', name: 'Machado'.repeat(10), quantity: 9999, note: 'Nota'.repeat(50) },
      { id: 'chest-long', characterId: null, name: 'Poção'.repeat(16), quantity: 9999, note: 'Detalhe'.repeat(28) },
    ],
    chestCoins: { cp: 999_999, sp: 999_999, ep: 999_999, gp: 999_999, pp: 999_999 },
  },
};
