import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { applyCoinDelta, type Coins, type InventoryItemView } from '@quest-fast/shared';
import { GroupInventory } from '../components/GroupInventory';
import { CURRENT_USER_ID, chestCoins, inventoryCharacters, inventoryItems } from './fixtures/inventory';

type ExampleProps = Omit<
  Parameters<typeof GroupInventory>[0],
  'coins' | 'items' | 'onCreateItem' | 'onUpdateItem' | 'onDeleteItem' | 'onAdjustCoins'
> & {
  initialCoins?: Coins;
  initialItems?: InventoryItemView[];
};

function Example({ initialCoins = chestCoins, initialItems = inventoryItems, ...props }: ExampleProps) {
  const [coins, setCoins] = useState(initialCoins);
  const [items, setItems] = useState(initialItems);
  return (
    <div style={{ maxWidth: 1180 }}>
      <GroupInventory
        {...props}
        coins={coins}
        items={items}
        onCreateItem={(item) => setItems((current) => [...current, { id: `new-${current.length + 1}`, characterId: null, ...item }])}
        onUpdateItem={(itemId, patch) => setItems((current) => current.map((item) => (item.id === itemId ? { ...item, ...patch } : item)))}
        onDeleteItem={(itemId) => setItems((current) => current.filter((item) => item.id !== itemId))}
        onAdjustCoins={(delta) => setCoins((current) => {
          const applied = applyCoinDelta(current, delta);
          return 'coins' in applied ? applied.coins : current;
        })}
      />
    </div>
  );
}

const meta = {
  title: 'Componentes/Inventário do grupo',
  component: Example,
  args: {
    characters: inventoryCharacters,
    currentUserId: CURRENT_USER_ID,
    onTransfer: fn(),
  },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {
  play: async ({ canvasElement }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const page = within(region);
      await expect(page.getByRole('heading', { name: 'Baú do grupo' })).toBeVisible();
      await expect(page.getByText('Poção de cura')).toBeVisible();
      const form = page.getByRole('form', { name: 'Adicionar item ao baú' });
      await userEvent.type(within(form).getByLabelText(/Nome/), 'Pé de cabra');
      await userEvent.type(within(form).getByLabelText(/Nota/), 'De ferro');
      await userEvent.click(within(form).getByRole('button', { name: 'Adicionar item' }));
      await expect(page.getByText('Pé de cabra')).toBeVisible();

      const list = page.getByRole('list', { name: 'Itens no baú do grupo' });
      const row = within(list).getAllByRole('listitem').find((item) => item.textContent?.includes('Poção de cura'));
      await expect(row).toBeDefined();
      await userEvent.click(within(row!).getByRole('button', { name: 'Mover para ficha' }));
      await expect(page.getByRole('form', { name: 'Mover Poção de cura para a ficha' })).toBeVisible();
    }
  },
};

export const Vazio: Story = {
  args: { initialItems: [], initialCoins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, characters: [] },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region);
    await expect(page.getByText('O baú do grupo está vazio.')).toBeVisible();
    await expect(page.getByText('Nenhum item identificado nas fichas.')).toBeVisible();
  },
};

export const Arquivado: Story = {
  args: { archived: true },
  play: async ({ canvasElement }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const page = within(region);
      await expect(page.getByText('Mesa arquivada: o baú fica só para leitura.')).toBeVisible();
      await expect(page.queryByRole('form', { name: 'Adicionar item ao baú' })).toBeNull();
      await expect(page.queryByRole('button', { name: 'Editar' })).toBeNull();
    }
  },
};

export const SemPersonagemProprio: Story = {
  args: { currentUserId: 'outsider' },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region);
    await expect(page.getByText(/crie um personagem nesta campanha/)).toBeVisible();
    await expect(page.queryByRole('button', { name: 'Mover para ficha' })).toBeNull();
    await expect(page.queryByRole('region', { name: 'Mover moedas entre o baú e uma ficha' })).toBeNull();
  },
};

export const PiorCaso: Story = {
  args: {
    initialCoins: { cp: 999_999, sp: 999_999, ep: 999_999, gp: 999_999, pp: 999_999 },
    initialItems: [
      { id: 'long', characterId: null, name: 'Poção'.repeat(16), quantity: 9999, note: 'Detalhe'.repeat(28) },
      { id: 'chest-2', characterId: null, name: 'Corda', quantity: 1, note: '' },
      { id: 'char-long', characterId: 'hazin', name: 'Espada'.repeat(13), quantity: 9999, note: 'Nota'.repeat(50) },
    ],
    characters: [
      { id: 'hazin', name: 'Hazin Dan, o machado que atravessou as Planícies de Cinza', ownerId: 'daniel', ownerName: 'Daniel de Alencar Figueiredo' },
    ],
  },
};
