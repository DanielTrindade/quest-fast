import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { ScreenHint, type HintStop } from '../components/ScreenHint';

const STOPS: HintStop[] = [
  { target: 'panel', title: 'Seu turno começa aqui', body: 'No topo, de quem é a vez. Em Ações você ataca e conjura; em Dados, rola o que quiser.' },
  { target: 'map', title: 'O mapa da cena', body: 'Quando o mestre abre uma cena, ela aparece aqui. Arraste o seu token para se mover.' },
];

function Example(props: { onDone: () => void }) {
  return <div className="relative grid min-h-[440px] content-start gap-4 pb-64 @min-[640px]:grid-cols-[minmax(0,1fr)_240px]">
    <div data-hint="map" className="grid min-h-48 place-items-center rounded-panel border border-border bg-surface-overlay text-text-muted">Mapa</div>
    <div data-hint="panel" className="grid min-h-48 place-items-center rounded-panel border border-border-strong bg-card text-text-muted">Painel da mesa</div>
    <ScreenHint title="Primeira vez na Mesa?" intro="Em 30 segundos mostramos onde fica cada parte da tela." stops={STOPS} onDone={props.onDone} />
  </div>;
}

const meta = { title: 'Onboarding/Dica da primeira visita', component: Example, args: { onDone: fn() } } satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

const regions = (canvasElement: HTMLElement) => within(canvasElement).getAllByRole('region', { name: /^Tema / });

export const Convite: Story = {};

export const Passeio: Story = {
  name: 'Passeio pelas partes',
  play: async ({ canvasElement, args }) => {
    for (const region of regions(canvasElement)) {
      const canvas = within(region);
      const panel = region.querySelector('[data-hint="panel"]');
      const map = region.querySelector('[data-hint="map"]');
      await userEvent.click(canvas.getByRole('button', { name: 'Mostrar' }));
      await waitFor(() => expect(panel).toHaveAttribute('data-hint-active'));
      await userEvent.click(canvas.getByRole('button', { name: 'Próxima' }));
      await waitFor(() => expect(map).toHaveAttribute('data-hint-active'));
      await expect(panel).not.toHaveAttribute('data-hint-active');
      await userEvent.click(canvas.getByRole('button', { name: 'Entendi' }));
    }
    await expect(args.onDone).toHaveBeenCalledTimes(2);
  },
};

export const AgoraNao: Story = {
  name: 'Agora não',
  play: async ({ canvasElement, args }) => {
    for (const region of regions(canvasElement)) {
      await userEvent.click(within(region).getByRole('button', { name: 'Agora não' }));
    }
    await expect(args.onDone).toHaveBeenCalledTimes(2);
  },
};
