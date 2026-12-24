import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { applyCoinDelta, type Coins, type InventoryItemView } from '@quest-fast/shared';
import { Button } from '../components/Button';
import { GroupInventory } from '../components/GroupInventory';
import { CURRENT_USER_ID, chestCoins, inventoryCharacters, inventoryItems } from './fixtures/inventory';

type ExampleProps = Omit<
  Parameters<typeof GroupInventory>[0],
  'coins' | 'items' | 'onCreateItem' | 'onUpdateItem' | 'onDeleteItem' | 'onAdjustCoins'
> & {
  initialCoins?: Coins;
  initialItems?: InventoryItemView[];
  /** The first edit finds the item already taken from, as the server answers it. */
  takenMeanwhile?: number;
  /** Shows a button that archives the campaign, as the master would elsewhere. */
  archivable?: boolean;
};

function Example({ initialCoins = chestCoins, initialItems = inventoryItems, takenMeanwhile = 0, archivable = false, archived = false, ...props }: ExampleProps) {
  const [coins, setCoins] = useState(initialCoins);
  const [items, setItems] = useState(initialItems);
  const [taken, setTaken] = useState(takenMeanwhile === 0);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(archived);
  return (
    <div style={{ maxWidth: 1180 }}>
      <GroupInventory
        {...props}
        archived={closed}
        error={error}
        coins={coins}
        items={items}
        onCreateItem={(item, onSaved) => {
          setItems((current) => [...current, { id: `new-${current.length + 1}`, characterId: null, ...item }]);
          onSaved();
        }}
        onUpdateItem={(itemId, patch, onSaved) => {
          if (!taken) {
            setTaken(true);
            setError('A quantidade do item mudou enquanto você editava. Confira e tente de novo.');
            setItems((current) => current.map((item) => (item.id === itemId ? { ...item, quantity: item.quantity - takenMeanwhile } : item)));
            return;
          }
          setError(null);
          setItems((current) => current.map((item) => (item.id === itemId ? { ...item, ...patch } : item)));
          onSaved();
        }}
        onDeleteItem={(itemId) => setItems((current) => current.filter((item) => item.id !== itemId))}
        onAdjustCoins={(delta, onSaved) => {
          setCoins((current) => {
            const applied = applyCoinDelta(current, delta);
            return 'coins' in applied ? applied.coins : current;
          });
          onSaved();
        }}
      />
      {archivable && <Button variant="secondary" onClick={() => setClosed(true)}>Arquivar a mesa</Button>}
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

/** A refused edit keeps the draft and asks to check the quantity before it goes again. */
export const EdicaoRecusada: Story = {
  name: 'Edição recusada',
  args: { takenMeanwhile: 2 },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region!);
    const chest = within(page.getByRole('list', { name: 'Itens no baú do grupo' }));
    await userEvent.click(chest.getAllByRole('button', { name: 'Editar' })[0]!);
    const form = within(page.getByRole('form', { name: 'Editar Poção de cura' }));
    const quantity = form.getByLabelText(/Quantidade/);
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '5');
    const save = form.getByRole('button', { name: 'Salvar item' });
    await userEvent.click(save);
    await expect(page.getByRole('alert')).toHaveTextContent('A quantidade do item mudou');
    await expect(quantity).toHaveValue(5);
    await userEvent.click(save);
    await expect(form.getByText('Agora são 1 (eram 3). Confira e salve de novo.')).toBeVisible();
    await expect(quantity).toHaveValue(5);
    await userEvent.click(save);
    await expect(page.queryByRole('form', { name: 'Editar Poção de cura' })).toBeNull();
    await expect(chest.getByText('×5')).toBeVisible();
  },
};

/** Undoing the quantity after a conflict saves only the note: what someone took stays taken. */
export const EdicaoDesfeitaAposConflito: Story = {
  name: 'Edição desfeita após conflito',
  args: { takenMeanwhile: 2 },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region!);
    const chest = within(page.getByRole('list', { name: 'Itens no baú do grupo' }));
    await userEvent.click(chest.getAllByRole('button', { name: 'Editar' })[0]!);
    const form = within(page.getByRole('form', { name: 'Editar Poção de cura' }));
    const quantity = form.getByLabelText(/Quantidade/);
    const save = form.getByRole('button', { name: 'Salvar item' });
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '5');
    await userEvent.click(save);
    await userEvent.click(save);
    await expect(form.getByText('Agora são 1 (eram 3). Confira e salve de novo.')).toBeVisible();
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '3');
    await userEvent.type(form.getByLabelText(/Nota/), ' escura');
    await userEvent.click(save);
    await expect(chest.getByText('Vermelha escura')).toBeVisible();
    const potion = chest.getByText('Poção de cura').closest('li')!;
    await expect(within(potion).getByText('×1')).toBeVisible();
  },
};

/** Archiving elsewhere closes an editor already open: nothing is left to send. */
export const ArquivadoDuranteAEdicao: Story = {
  name: 'Arquivado durante a edição',
  args: { archivable: true },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region!);
    const chest = within(page.getByRole('list', { name: 'Itens no baú do grupo' }));
    await userEvent.click(chest.getAllByRole('button', { name: 'Editar' })[0]!);
    await expect(page.getByRole('button', { name: 'Salvar item' })).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Arquivar a mesa' }));
    await expect(page.queryByRole('button', { name: 'Salvar item' })).toBeNull();
    await expect(chest.getByText('Poção de cura')).toBeVisible();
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
