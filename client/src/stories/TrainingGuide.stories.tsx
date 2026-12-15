import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { TrainingGuide } from '../components/TrainingGuide';

const meta = {
  title: 'Onboarding/Mesa de treino',
  component: TrainingGuide,
  args: {
    steps: [
      { id: 'roll', done: true },
      { id: 'attack', done: false },
      { id: 'move', done: false },
      { id: 'damage', done: false },
      { id: 'turn', done: false },
    ],
    completed: false,
    onEnd: fn(),
    onBackToCampaigns: fn(),
  },
  decorators: [(Story) => <div className="max-w-xl"><Story /></div>],
} satisfies Meta<typeof TrainingGuide>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmAndamento: Story = {
  name: 'Em andamento',
  play: async ({ canvasElement, args }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const canvas = within(region);
      await expect(canvas.getByText('Rolar pela ficha')).toBeVisible();
      await expect(canvas.getByText('Atacar o monstro com alvo e dano')).toBeVisible();
      await expect(canvas.getByText('Mover o token no mapa')).toBeVisible();
    }
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      await userEvent.click(within(region).getByRole('button', { name: 'Encerrar treino' }));
      await expect(within(region).getByRole('group', { name: 'Encerrar treino?' })).toBeVisible();
      await userEvent.click(within(region).getByRole('button', { name: 'Apagar treino' }));
    }
    await expect(args.onEnd).toHaveBeenCalledTimes(2);
  },
};

export const Concluido: Story = {
  name: 'Concluído',
  args: {
    completed: true,
    steps: [
      { id: 'roll', done: true },
      { id: 'attack', done: true },
      { id: 'move', done: true },
      { id: 'damage', done: true },
      { id: 'turn', done: true },
    ],
  },
  play: async ({ canvasElement, args }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const canvas = within(region);
      await expect(canvas.getByText('Você está pronto para a mesa de verdade')).toBeVisible();
      await userEvent.click(canvas.getByRole('button', { name: 'Voltar às campanhas' }));
    }
    await expect(args.onBackToCampaigns).toHaveBeenCalledTimes(2);
  },
};

export const Jogador: Story = {
  name: 'Jogador (três passos)',
  args: {
    steps: [
      { id: 'roll', done: false },
      { id: 'attack', done: false },
      { id: 'move', done: false },
    ],
  },
};

export const ComErro: Story = {
  name: 'Erro ao encerrar',
  args: {
    error: 'Há alterações em andamento nesta mesa. Tente de novo em instantes.',
    ending: true,
  },
};
