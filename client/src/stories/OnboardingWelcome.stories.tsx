import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { OnboardingRole } from '@quest-fast/shared';
import { Button } from '../components/Button';
import { OnboardingWelcome } from '../components/OnboardingWelcome';

function Example({ onChoose, onSkip }: { onChoose: (role: OnboardingRole) => void; onSkip: () => void }) {
  const [open, setOpen] = useState(true);
  return <>
    {!open && <Button onClick={() => setOpen(true)}>Ver as boas-vindas</Button>}
    <OnboardingWelcome open={open} modal={false}
      onChoose={(role) => { onChoose(role); setOpen(false); }}
      onSkip={() => { onSkip(); setOpen(false); }} />
  </>;
}

const meta = {
  title: 'Onboarding/Boas-vindas',
  component: Example,
  args: { onChoose: fn(), onSkip: fn() },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

const regions = (canvasElement: HTMLElement) => within(canvasElement).getAllByRole('region', { name: /^Tema / });

export const Padrao: Story = { name: 'Escolha do papel' };

export const VouMestrar: Story = {
  name: 'Escolher "Vou mestrar"',
  play: async ({ canvasElement, args }) => {
    for (const region of regions(canvasElement)) {
      const canvas = within(region);
      await userEvent.click(canvas.getByRole('button', { name: /Vou mestrar/ }));
      await waitFor(() => expect(canvas.queryByRole('dialog')).not.toBeInTheDocument());
    }
    await expect(args.onChoose).toHaveBeenCalledWith('master');
  },
};

export const SoOlhar: Story = {
  name: 'Só quero olhar',
  play: async ({ canvasElement, args }) => {
    for (const region of regions(canvasElement)) {
      const canvas = within(region);
      await userEvent.click(canvas.getByRole('button', { name: 'Só quero olhar por enquanto' }));
      await expect(canvas.getByRole('button', { name: 'Ver as boas-vindas' })).toBeInTheDocument();
    }
    await expect(args.onSkip).toHaveBeenCalledTimes(2);
  },
};
