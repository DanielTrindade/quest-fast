import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SkillChip } from '../components/SkillChip';
import { TaskHint } from '../components/TaskHint';

function Example({ onDismiss, onRoll }: { onDismiss: () => void; onRoll: () => void }) {
  return (
    <div className="grid max-w-md gap-3">
      <TaskHint title="Faça sua primeira rolagem" body="Toque num teste da sua ficha, como Destreza ou Percepção. O servidor rola, soma o bônus e a mesa toda vê o resultado no feed."
        dismissLabel="Agora não" onDismiss={onDismiss} />
      <div data-hint="quick-tests" data-hint-active="" className="flex flex-wrap gap-2 rounded-control">
        <SkillChip label="Atletismo" bonus={5} onRoll={onRoll} />
        <SkillChip label="Percepção" bonus={3} onRoll={onRoll} />
        <SkillChip label="Furtividade" bonus={-1} onRoll={onRoll} />
      </div>
    </div>
  );
}

const meta = {
  title: 'Onboarding/Dica-tarefa',
  component: Example,
  args: { onDismiss: fn(), onRoll: fn() },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

const regions = (canvasElement: HTMLElement) => within(canvasElement).getAllByRole('region', { name: /^Tema / });

export const PrimeiraRolagem: Story = { name: 'Mesa: primeira rolagem' };

export const AgoraNao: Story = {
  name: 'Deixar para depois',
  play: async ({ canvasElement, args }) => {
    for (const region of regions(canvasElement)) {
      await userEvent.click(within(region).getByRole('button', { name: 'Agora não' }));
    }
    await expect(args.onDismiss).toHaveBeenCalledTimes(2);
  },
};

/** The Preparo's task has no way out of its own when the step must still happen. */
export const SemSaida: Story = {
  name: 'Preparo: sem botão de saída',
  render: () => (
    <div className="max-w-md">
      <TaskHint title="Envie o mapa da primeira cena" body="Uma imagem com o grid do lugar. Os jogadores só veem a cena quando você abrir para a mesa." />
    </div>
  ),
};
