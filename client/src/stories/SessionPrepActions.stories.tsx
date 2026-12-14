import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SessionPrepActions } from '../components/SessionPrepActions';

function firstTheme(canvasElement: HTMLElement) {
  const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
  return within(region);
}

const meta = {
  title: 'Componentes/SessionPrepActions',
  component: SessionPrepActions,
  args: {
    canWrite: true,
    onOpenJournal: fn(),
    onNewJournal: fn(),
    onGenerateSummary: fn(),
  },
  decorators: [(Story) => <div style={{ maxWidth: 820 }}><Story /></div>],
} satisfies Meta<typeof SessionPrepActions>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Atalhos: Story = {
  name: 'Atalhos de preparação e resumo',
  play: async ({ canvasElement, args }) => {
    const section = firstTheme(canvasElement);
    await userEvent.click(section.getByRole('button', { name: /Abrir diário/ }));
    await userEvent.click(section.getByRole('button', { name: /Nova nota de preparação/ }));
    await userEvent.click(section.getByRole('button', { name: /Gerar resumo do feed/ }));
    await expect(args.onOpenJournal).toHaveBeenCalled();
    await expect(args.onNewJournal).toHaveBeenCalled();
    await expect(args.onGenerateSummary).toHaveBeenCalled();
  },
};

export const Arquivada: Story = {
  name: 'Mesa arquivada',
  args: { canWrite: false },
  play: async ({ canvasElement }) => {
    const section = firstTheme(canvasElement);
    await expect(section.getByRole('button', { name: /Abrir diário/ })).toBeVisible();
    await expect(section.queryByRole('button', { name: /Nova nota/ })).toBeNull();
    await expect(section.queryByRole('button', { name: /Gerar resumo/ })).toBeNull();
  },
};
