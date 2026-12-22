import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { FirstSteps } from '../components/FirstSteps';

const meta = {
  title: 'Onboarding/Primeiros passos',
  component: FirstSteps,
  args: {
    onStart: fn(),
    onDismiss: fn(),
    steps: [
      { id: 'sign-in', done: true },
      { id: 'join', done: false },
      { id: 'character', done: false },
      { id: 'roll', done: false },
    ],
  },
  decorators: [(Story) => <div className="max-w-xl"><Story /></div>],
} satisfies Meta<typeof FirstSteps>;
export default meta;
type Story = StoryObj<typeof meta>;

export const JogadorNovo: Story = {
  name: 'Jogador novo',
  play: async ({ canvasElement, args }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const canvas = within(region);
      await expect(canvas.getAllByRole('button', { name: 'Entrar com código' })).toHaveLength(1);
      await userEvent.click(canvas.getByRole('button', { name: 'Entrar com código' }));
    }
    await expect(args.onStart).toHaveBeenCalledWith('join');
  },
};

export const ListaAberta: Story = {
  name: 'Lista aberta',
  args: { defaultOpen: true },
};

export const AbrirALista: Story = {
  name: 'Abrir e esconder pela lista',
  play: async ({ canvasElement, args }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const canvas = within(region);
      const toggle = canvas.getByRole('button', { name: 'Ver todos os primeiros passos' });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(toggle);
      await expect(canvas.getByRole('button', { name: 'Recolher os primeiros passos' })).toHaveAttribute('aria-expanded', 'true');
      await userEvent.click(canvas.getByRole('button', { name: 'Esconder os primeiros passos' }));
    }
    await expect(args.onDismiss).toHaveBeenCalledTimes(2);
  },
};

/** On Jogadores the invite is right below: the line explains it instead of linking to the same screen. */
export const NaTelaDoConvite: Story = {
  name: 'Mestre na tela do convite',
  args: {
    here: ['invite'],
    steps: [
      { id: 'sign-in', done: true },
      { id: 'create-campaign', done: true },
      { id: 'invite', done: false },
      { id: 'scene', done: false },
    ],
  },
  play: async ({ canvasElement }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const canvas = within(region);
      await expect(canvas.queryByRole('button', { name: 'Abrir o convite' })).toBeNull();
      await expect(canvas.getAllByText(/Conta assim que você copia o link/)[0]).toBeVisible();
    }
  },
};

export const MestreNoMeio: Story = {
  name: 'Mestre no meio do caminho',
  args: {
    steps: [
      { id: 'sign-in', done: true },
      { id: 'create-campaign', done: true },
      { id: 'invite', done: true },
      { id: 'scene', done: false },
    ],
  },
};

export const TudoFeito: Story = {
  name: 'Tudo feito',
  args: {
    steps: [
      { id: 'sign-in', done: true },
      { id: 'create-campaign', done: true },
      { id: 'invite', done: true },
      { id: 'character', done: true },
      { id: 'roll', done: true },
    ],
  },
  /** "Tudo pronto" leaves by itself; the story waits for it. */
  play: async ({ canvasElement, args }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      await expect(within(region).getByText('Tudo pronto para jogar')).toBeVisible();
    }
    await waitFor(() => expect(args.onDismiss).toHaveBeenCalledTimes(2), { timeout: 8000 });
  },
};

export const ConvidadoNaMesa: Story = {
  name: 'Convidado: falta o personagem',
  args: {
    steps: [
      { id: 'sign-in', done: true },
      { id: 'join', done: true },
      { id: 'character', done: false },
      { id: 'roll', done: false },
    ],
  },
};

export const TreinoOpcional: Story = {
  name: 'Treino opcional depois do caminho',
  args: {
    steps: [
      { id: 'sign-in', done: true },
      { id: 'join', done: true },
      { id: 'character', done: true },
      { id: 'roll', done: true },
      { id: 'train', done: false, optional: true },
    ],
  },
  play: async ({ canvasElement, args }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const canvas = within(region);
      await expect(canvas.getByText('Primeiros passos, 4 de 4')).toBeVisible();
      await expect(canvas.getByText('Opcional')).toBeVisible();
      await userEvent.click(canvas.getByRole('button', { name: 'Treinar um combate' }));
    }
    await expect(args.onStart).toHaveBeenCalledWith('train');
  },
};

export const SoLeitura: Story = { name: 'Só leitura', args: { onStart: undefined, onDismiss: undefined } };
