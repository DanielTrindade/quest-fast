import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { AdvancementNotice } from '../components/AdvancementNotice';

const meta = {
  title: 'Componentes/Aviso de evolução',
  component: AdvancementNotice,
  args: { level: 4, experience: 1500, pendingMilestones: 0 },
  decorators: [(Story) => <div style={{ maxWidth: 560 }}><Story /></div>],
} satisfies Meta<typeof AdvancementNotice>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SemAviso: Story = {
  name: 'Sem evolução pendente',
  play: async ({ canvasElement }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      await expect(within(region).queryByRole('region', { name: 'Evolução pendente' })).toBeNull();
    }
  },
};

export const XpSuficiente: Story = {
  name: 'XP atingiu o próximo nível',
  args: { level: 4, experience: 6500 },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const notice = within(region).getByRole('region', { name: 'Evolução pendente' });
    await expect(within(notice).getByText(/XP suficiente para o nível 5 \(6\.500 XP\)/)).toBeVisible();
    await expect(within(notice).getByText(/o nível não sobe sozinho/)).toBeVisible();
  },
};

export const MarcoPendente: Story = {
  name: 'Marco pendente de evolução',
  args: { level: 4, experience: 1500, pendingMilestones: 1 },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    await expect(within(region).getByText(/Marco pendente de evolução/)).toBeVisible();
  },
};

export const Ambos: Story = {
  name: 'XP e marcos pendentes',
  args: { level: 4, experience: 6500, pendingMilestones: 2 },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const notice = within(region).getByRole('region', { name: 'Evolução pendente' });
    await expect(within(notice).getByText(/2 marcos pendentes de evolução/)).toBeVisible();
    await expect(within(notice).getByText(/XP suficiente para o nível 5/)).toBeVisible();
  },
};

export const NivelMaximo: Story = {
  name: 'Nível máximo com marco pendente',
  args: { level: 20, experience: 355000, pendingMilestones: 1 },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const notice = within(region).getByRole('region', { name: 'Evolução pendente' });
    await expect(within(notice).queryByText(/XP suficiente/)).toBeNull();
    await expect(within(notice).getByText(/Marco pendente de evolução/)).toBeVisible();
  },
};
