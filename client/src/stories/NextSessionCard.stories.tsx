import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import { NextSessionCard } from '../components/NextSessionCard';
import { formatDateTime } from '../lib/format';

function firstTheme(canvasElement: HTMLElement) {
  const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
  return within(region);
}

const meta = {
  title: 'Componentes/Sessão',
  component: NextSessionCard,
  args: { nextSessionAt: '2026-12-13T22:00:00.000Z', canWrite: false },
  decorators: [(Story) => <div style={{ maxWidth: 720 }}><Story /></div>],
} satisfies Meta<typeof NextSessionCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ProximaSessaoJogador: Story = {
  name: 'Próxima sessão: jogador',
  play: async ({ canvasElement }) => {
    const card = firstTheme(canvasElement);
    await expect(card.getByText(formatDateTime('2026-12-13T22:00:00.000Z'))).toBeVisible();
    await expect(card.getByText('Horário no seu fuso.')).toBeVisible();
    await expect(card.queryByRole('button', { name: /Alterar|Definir|Limpar/ })).toBeNull();
  },
};

export const ProximaSessaoSemDataJogador: Story = {
  name: 'Próxima sessão: sem data, jogador',
  args: { nextSessionAt: null },
  play: async ({ canvasElement }) => {
    const card = firstTheme(canvasElement);
    await expect(card.getByText('Ainda sem data marcada')).toBeVisible();
    await expect(card.getByText(/Quando o mestre marcar/)).toBeVisible();
  },
};

export const ProximaSessaoMestreAltera: Story = {
  name: 'Próxima sessão: mestre altera',
  args: { canWrite: true, onSet: fn(), onClear: fn() },
  play: async ({ canvasElement, args }) => {
    const card = firstTheme(canvasElement);
    await userEvent.click(card.getByRole('button', { name: /Alterar/ }));
    const input = card.getByLabelText(/Data e hora/);
    fireEvent.change(input, { target: { value: '2026-12-20T19:30' } });
    await userEvent.click(card.getByRole('button', { name: 'Salvar data' }));
    await expect(args.onSet).toHaveBeenCalledWith(new Date(2026, 11, 20, 19, 30).toISOString());
    await waitFor(() => expect(card.queryByLabelText(/Data e hora/)).not.toBeInTheDocument());
  },
};

export const ProximaSessaoMestreLimpa: Story = {
  name: 'Próxima sessão: mestre limpa',
  args: { canWrite: true, onSet: fn(), onClear: fn() },
  play: async ({ canvasElement, args }) => {
    const card = firstTheme(canvasElement);
    await userEvent.click(card.getByRole('button', { name: /Limpar/ }));
    await expect(args.onClear).toHaveBeenCalled();
  },
};

export const ProximaSessaoMestreSemData: Story = {
  name: 'Próxima sessão: mestre define',
  args: { nextSessionAt: null, canWrite: true, onSet: fn(), onClear: fn() },
  play: async ({ canvasElement }) => {
    const card = firstTheme(canvasElement);
    await userEvent.click(card.getByRole('button', { name: 'Definir próxima sessão' }));
    await userEvent.click(card.getByRole('button', { name: 'Salvar data' }));
    await expect(card.getByText('Informe a data e a hora da próxima sessão.')).toBeVisible();
  },
};

export const ProximaSessaoComErro: Story = {
  name: 'Próxima sessão: erro ao salvar',
  args: { canWrite: true, onSet: fn(), onClear: async () => { throw new Error('Esta mesa está arquivada.'); } },
  play: async ({ canvasElement }) => {
    const card = firstTheme(canvasElement);
    await userEvent.click(card.getByRole('button', { name: /Limpar/ }));
    await expect(await card.findByRole('alert')).toHaveTextContent('Esta mesa está arquivada.');
  },
};
