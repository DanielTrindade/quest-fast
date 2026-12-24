import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { RULER_LIMITS } from '@quest-fast/shared';
import { RulerBar } from '../components/RulerBar';
import { RulerTool } from '../components/RulerTool';

type Props = Parameters<typeof RulerTool>[0];

/** The tool keeping its own state, as the screen will. */
function Stateful(props: Props) {
  const [measuring, setMeasuring] = useState(props.measuring);
  return <RulerTool {...props} measuring={measuring} onMeasuringChange={(next) => { setMeasuring(next); props.onMeasuringChange(next); }} />;
}

const meta = {
  title: 'Componentes/RulerTool',
  component: RulerTool,
  args: { measuring: false, onMeasuringChange: fn() },
  render: (args) => <Stateful {...args} />,
  decorators: [(Story) => <div className="max-w-xs"><Story /></div>],
} satisfies Meta<typeof RulerTool>;
export default meta;
type Story = StoryObj<typeof meta>;

function firstTheme(canvasElement: HTMLElement) {
  const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
  return within(region);
}

export const Guardada: Story = {
  play: async ({ canvasElement, args }) => {
    const tool = firstTheme(canvasElement);
    await userEvent.click(tool.getByRole('button', { name: 'Medir distância' }));
    await expect(args.onMeasuringChange).toHaveBeenLastCalledWith(true);
    await expect(tool.getByText(/Pressione de novo para fazer uma curva/)).toBeInTheDocument();
    await userEvent.click(tool.getByRole('button', { name: 'Voltar a mover o mapa' }));
    await expect(args.onMeasuringChange).toHaveBeenLastCalledWith(false);
  },
};

export const MestreComFog: Story = {
  name: 'Na mão, mestre com fog',
  args: { measuring: true, fogged: true },
};

export const CenaFechada: Story = {
  name: 'Na mão, cena fechada para a mesa',
  args: { measuring: true, shared: false, fogged: true },
  play: async ({ canvasElement }) => {
    await expect(firstTheme(canvasElement).getByText(/só você vê/)).toBeInTheDocument();
  },
};

export const BarraNoLimite: Story = {
  name: 'Barra: no limite de pontos',
  render: () => <RulerBar label="128 casas, 192 m" points={RULER_LIMITS.maxPoints} full onUndo={fn()} onClear={fn()} />,
};
