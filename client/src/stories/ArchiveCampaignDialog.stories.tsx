import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { ArchiveCampaignDialog } from '../components/ArchiveCampaignDialog';

function Example({ onConfirm, error, pending }: { onConfirm: () => void; error?: string; pending?: boolean }) {
  const [open, setOpen] = useState(false);
  return <ArchiveCampaignDialog campaignName="Mesa criada por engano" open={open} onOpenChange={setOpen}
    onConfirm={() => { onConfirm(); if (!error) setOpen(false); }} error={error} pending={pending} />;
}

const meta = {
  title: 'Componentes/ArchiveCampaignDialog',
  component: Example,
  args: { onConfirm: fn() },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Confirmar: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(within(canvasElement).getAllByRole('region', { name: /^Tema / })[0]);
    const trigger = canvas.getByRole('button', { name: 'Arquivar mesa' });
    await userEvent.click(trigger);
    const dialog = await canvas.findByRole('dialog', { name: 'Arquivar Mesa criada por engano?' });
    await expect(dialog).toHaveTextContent('Você pode reabrir quando quiser');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Arquivar mesa' }));
    await expect(args.onConfirm).toHaveBeenCalled();
    await waitFor(() => expect(canvas.queryByRole('dialog')).not.toBeInTheDocument());
    await expect(trigger).toHaveFocus();
  },
};

export const ComErro: Story = {
  name: 'Com erro',
  args: { error: 'Ação permitida apenas ao mestre.' },
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getAllByRole('region', { name: /^Tema / })[0]);
    await userEvent.click(canvas.getByRole('button', { name: 'Arquivar mesa' }));
    const dialog = await canvas.findByRole('dialog');
    await expect(within(dialog).getByRole('alert')).toHaveTextContent('Ação permitida apenas ao mestre.');
    // Left open, the dialog hides the second theme from the checks that follow.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(canvas.queryByRole('dialog')).not.toBeInTheDocument());
  },
};

/** Open, not modal, so the layout checks see it: a valid name at the 80-character limit, with no spaces. */
export const NomeNoLimite: Story = {
  name: 'Nome no limite, aberto',
  render: () => <ArchiveCampaignDialog campaignName={'Mesacriadaporengano'.repeat(5).slice(0, 80)} open modal={false} withTrigger={false}
    onOpenChange={() => {}} onConfirm={() => {}} error="Há alterações em andamento nesta mesa. Tente de novo em instantes." />,
  play: async ({ canvasElement }) => {
    const canvas = within(within(canvasElement).getAllByRole('region', { name: /^Tema / })[0]);
    const dialog = await canvas.findByRole('dialog');
    await expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
  },
};
