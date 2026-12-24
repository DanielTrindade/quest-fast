import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { applyCoinDelta, type CoinDelta, type Coins } from '@quest-fast/shared';
import { Button } from '../components/Button';
import { CoinPurse } from '../components/CoinPurse';

function Example({ editable = true, incoming = false }: { editable?: boolean; incoming?: boolean }) {
  const [coins, setCoins] = useState<Coins>({ cp: 12, sp: 30, ep: 0, gp: 122, pp: 2 });
  const save = (delta: CoinDelta) => setCoins((current) => {
    const applied = applyCoinDelta(current, delta);
    return 'coins' in applied ? applied.coins : current;
  });
  return (
    <div style={{ maxWidth: 520 }}>
      <CoinPurse coins={coins} editable={editable} onSave={(delta, onSaved) => {
        save(delta);
        onSaved();
      }} />
      {incoming && <Button variant="secondary" onClick={() => save({ gp: 1 })}>Receber 1 PO do baú</Button>}
      <p className="text-small text-text-secondary" aria-live="polite" style={{ marginTop: 8 }}>Ouro salvo: {coins.gp}</p>
    </div>
  );
}

const meta = { title: 'Componentes/CoinPurse', component: Example } satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Dono: Story = {};
export const Consulta: Story = { args: { editable: false } };

export const Salvar: Story = {
  play: async ({ canvasElement }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const gold = within(region).getByLabelText('Ouro (PO)');
      await userEvent.clear(gold);
      await userEvent.type(gold, '100');
      await userEvent.click(within(region).getByRole('button', { name: 'Salvar moedas' }));
      await expect(within(region).getByText('Ouro salvo: 100')).toBeVisible();
    }
  },
};

/** Coins that arrive while the owner edits keep the draft, and both changes count. */
export const SaldoMudaDuranteAEdicao: Story = {
  name: 'Saldo muda durante a edição',
  args: { incoming: true },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const purse = within(region!);
    const gold = purse.getByLabelText('Ouro (PO)');
    await userEvent.clear(gold);
    await userEvent.type(gold, '100');
    await userEvent.click(purse.getByRole('button', { name: 'Receber 1 PO do baú' }));
    await expect(purse.getByText('Ouro salvo: 123')).toBeVisible();
    await expect(gold).toHaveValue(100);
    await expect(purse.getByText(/O saldo mudou enquanto você editava/)).toBeVisible();
    await userEvent.click(purse.getByRole('button', { name: 'Salvar moedas' }));
    await expect(purse.getByText('Ouro salvo: 101')).toBeVisible();
    await expect(gold).toHaveValue(101);
  },
};

/** Typing the same amount another way is no edit: the balance keeps following the sheet. */
export const MesmoValor: Story = {
  name: 'Mesmo valor com zero à esquerda',
  args: { incoming: true },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const purse = within(region!);
    const gold = purse.getByLabelText('Ouro (PO)');
    await userEvent.clear(gold);
    await expect(gold).toHaveValue(null);
    await userEvent.type(gold, '0122');
    await expect(purse.queryByRole('button', { name: 'Salvar moedas' })).toBeNull();
    await userEvent.click(purse.getByRole('button', { name: 'Receber 1 PO do baú' }));
    await expect(purse.getByText('Ouro salvo: 123')).toBeVisible();
    await expect(gold).toHaveValue(123);
  },
};
