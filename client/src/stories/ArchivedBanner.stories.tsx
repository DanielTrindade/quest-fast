import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ArchivedBanner } from '../components/ArchivedBanner';

const meta = {
  title: 'Componentes/ArchivedBanner',
  component: ArchivedBanner,
  args: { isMaster: true, onReopen: fn() },
} satisfies Meta<typeof ArchivedBanner>;
export default meta;
type Story = StoryObj<typeof meta>;

function firstTheme(canvasElement: HTMLElement) {
  const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
  return within(region);
}

export const Mestre: Story = {
  play: async ({ canvasElement, args }) => {
    const banner = firstTheme(canvasElement);
    await expect(banner.getByRole('complementary', { name: 'Mesa arquivada' })).toHaveTextContent('Mesa arquivada: só leitura.');
    await userEvent.click(banner.getByRole('button', { name: 'Reabrir mesa' }));
    await expect(args.onReopen).toHaveBeenCalled();
  },
};

export const Jogador: Story = {
  args: { isMaster: false },
  play: async ({ canvasElement }) => {
    const banner = firstTheme(canvasElement);
    await expect(banner.queryByRole('button', { name: 'Reabrir mesa' })).not.toBeInTheDocument();
    await expect(banner.getByText(/até o mestre reabrir/)).toBeVisible();
  },
};

export const Reabrindo: Story = { args: { reopening: true } };

export const ComErro: Story = {
  name: 'Com erro',
  args: { error: 'Algo deu errado. Tente novamente.' },
  play: async ({ canvasElement }) => {
    await expect(firstTheme(canvasElement).getByRole('alert')).toHaveTextContent('Algo deu errado');
  },
};
