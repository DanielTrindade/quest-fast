import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import type { SummaryDraftInput } from '@quest-fast/shared';
import { SummaryDraftDialog } from '../components/SummaryDraftDialog';
import { Button } from '../components/ui/button';
import { viewerTimeZone } from '../lib/session-time';

function firstTheme(canvasElement: HTMLElement) {
  const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
  return within(region);
}

function Example({ onSubmit, pending = false, error, startOpen = false, modal }: {
  onSubmit: (input: SummaryDraftInput) => void;
  pending?: boolean;
  error?: string;
  startOpen?: boolean;
  modal?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>Abrir resumo</Button>
      <SummaryDraftDialog
        open={open}
        onOpenChange={setOpen}
        onSubmit={(input) => {
          onSubmit(input);
          if (!pending && !error) setOpen(false);
        }}
        pending={pending}
        error={error}
        modal={modal}
      />
    </>
  );
}

const meta = {
  title: 'Componentes/SummaryDraftDialog',
  component: Example,
  args: { onSubmit: fn() },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PreencherEGerar: Story = {
  name: 'Preencher e gerar',
  play: async ({ canvasElement, args }) => {
    const region = firstTheme(canvasElement);
    await userEvent.click(region.getByRole('button', { name: 'Abrir resumo' }));
    const dialog = await region.findByRole('dialog', { name: 'Gerar resumo pelo feed' });
    const box = within(dialog);
    fireEvent.change(box.getByLabelText(/Início da sessão/), { target: { value: '2026-12-13T19:00' } });
    fireEvent.change(box.getByLabelText(/Fim da sessão/), { target: { value: '2026-12-13T23:00' } });
    await userEvent.click(box.getByRole('button', { name: 'Gerar rascunho' }));
    await expect(args.onSubmit).toHaveBeenCalledWith({
      from: new Date(2026, 11, 13, 19, 0).toISOString(),
      to: new Date(2026, 11, 13, 23, 0).toISOString(),
      timezone: viewerTimeZone(),
    });
    await waitFor(() => expect(region.queryByRole('dialog')).not.toBeInTheDocument());
  },
};

export const FimAntesDoInicio: Story = {
  play: async ({ canvasElement, args }) => {
    const region = firstTheme(canvasElement);
    await userEvent.click(region.getByRole('button', { name: 'Abrir resumo' }));
    const dialog = await region.findByRole('dialog', { name: 'Gerar resumo pelo feed' });
    const box = within(dialog);
    fireEvent.change(box.getByLabelText(/Início da sessão/), { target: { value: '2026-12-13T23:00' } });
    fireEvent.change(box.getByLabelText(/Fim da sessão/), { target: { value: '2026-12-13T19:00' } });
    await userEvent.click(box.getByRole('button', { name: 'Gerar rascunho' }));
    await expect(box.getByText('O fim deve ser depois do início.')).toBeVisible();
    await expect(args.onSubmit).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(region.queryByRole('dialog')).not.toBeInTheDocument());
  },
};

export const ErroDoServidor: Story = {
  name: 'Erro do servidor, aberto',
  args: { error: 'A campanha chegou ao limite de 500 entradas.' },
  render: (args) => <Example {...args} startOpen modal={false} />,
  play: async ({ canvasElement }) => {
    const region = firstTheme(canvasElement);
    const dialog = await region.findByRole('dialog', { name: 'Gerar resumo pelo feed' });
    await expect(within(dialog).getByRole('alert')).toHaveTextContent('A campanha chegou ao limite de 500 entradas.');
    await expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
  },
};

export const Salvando: Story = {
  args: { pending: true },
  render: (args) => <Example {...args} startOpen modal={false} />,
  play: async ({ canvasElement }) => {
    const region = firstTheme(canvasElement);
    const dialog = await region.findByRole('dialog', { name: 'Gerar resumo pelo feed' });
    const box = within(dialog);
    await expect(box.getByRole('button', { name: 'Gerar rascunho' })).toBeDisabled();
    await expect(box.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
  },
};
