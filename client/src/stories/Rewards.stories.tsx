import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { RewardDistributionForm, type RewardRecipient } from '../components/RewardDistributionForm';

const recipients: RewardRecipient[] = [
  { id: 'kaelen', name: 'Kaelen', ownerName: 'Rafael Costa', level: 3, experience: 900, pendingMilestones: 0 },
  { id: 'mira', name: 'Mira', ownerName: 'Bia Souza', level: 3, experience: 1500, pendingMilestones: 1 },
  { id: 'hazin', name: 'Hazin Dan, o machado que atravessou as Planícies de Cinza', ownerName: 'Daniel de Alencar Figueiredo', level: 4, experience: 6000, pendingMilestones: 0 },
];

const meta = {
  title: 'Componentes/Recompensas',
  component: RewardDistributionForm,
  args: { characters: recipients, onSubmit: fn() },
  decorators: [(Story) => <div style={{ maxWidth: 900 }}><Story /></div>],
} satisfies Meta<typeof RewardDistributionForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const XpComPrevia: Story = {
  name: 'Distribuir XP com prévia',
  play: async ({ canvasElement, args }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const page = within(region);
      await userEvent.click(page.getByRole('checkbox', { name: /Kaelen/ }));
      await userEvent.click(page.getByRole('checkbox', { name: /Mira/ }));
      await userEvent.type(page.getByLabelText('XP para cada personagem'), '300');
      await userEvent.click(page.getByRole('button', { name: 'Ver prévia' }));
      await expect(page.getByRole('heading', { name: 'Prévia da distribuição' })).toBeVisible();
      const xpList = page.getByRole('list', { name: 'XP por personagem' });
      await expect(xpList).toHaveTextContent('Kaelen: 900 → 1.200 XP');
      await expect(xpList).toHaveTextContent('Mira: 1.500 → 1.800 XP');
      await expect(page.getByText(/não sobe sozinho/)).toBeVisible();
      await userEvent.click(page.getByRole('button', { name: 'Confirmar distribuição' }));
    }
    await expect(args.onSubmit).toHaveBeenCalled();
    const request = (args.onSubmit as ReturnType<typeof fn>).mock.calls[0]![0] as Record<string, unknown>;
    expect(request.characterIds).toEqual(['kaelen', 'mira']);
    expect(request.reward).toEqual({ kind: 'xp', xp: 300 });
    expect(typeof request.requestId).toBe('string');
  },
};

export const XpNoTeto: Story = {
  name: 'Personagem no teto não bloqueia os outros',
  args: { characters: [recipients[0]!, { ...recipients[1]!, level: 20, experience: 355000 }] },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region!);
    await userEvent.click(page.getByRole('checkbox', { name: /Kaelen/ }));
    await userEvent.click(page.getByRole('checkbox', { name: /Mira/ }));
    await userEvent.type(page.getByLabelText('XP para cada personagem'), '300');
    await userEvent.click(page.getByRole('button', { name: 'Ver prévia' }));
    const xpList = page.getByRole('list', { name: 'XP por personagem' });
    await expect(xpList).toHaveTextContent('Kaelen: 900 → 1.200 XP');
    await expect(xpList).toHaveTextContent('Mira: 355.000 → 355.000 XP');
    await expect(within(xpList).getByText('Teto de 355.000 XP')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirmar distribuição' })).toBeEnabled();
  },
};

export const MoedasComSobra: Story = {
  name: 'Moedas com sobra explícita',
  play: async ({ canvasElement }) => {
    for (const region of within(canvasElement).getAllByRole('region', { name: /^Tema / })) {
      const page = within(region);
      await userEvent.click(page.getByRole('checkbox', { name: /Kaelen/ }));
      await userEvent.click(page.getByRole('checkbox', { name: /Mira/ }));
      await userEvent.click(page.getByRole('radio', { name: 'Só tesouro' }));
      await userEvent.type(page.getByLabelText('Ouro (PO) do tesouro'), '101');
      await userEvent.click(page.getByRole('button', { name: 'Ver prévia' }));
      await expect(page.getByRole('list', { name: 'Divisão das moedas' })).toHaveTextContent('101 no total · 50 para cada personagem · sobra para o baú: 1 PO');
      await expect(page.getByText(/Divisão por denominação, sem câmbio/)).toBeVisible();
    }
  },
};

export const MarcoEItem: Story = {
  name: 'Marco e item para destinatário',
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region);
    await userEvent.click(page.getByRole('checkbox', { name: /Kaelen/ }));
    await userEvent.click(page.getByRole('checkbox', { name: /Mira/ }));
    await userEvent.click(page.getByRole('radio', { name: 'Marco' }));
    await userEvent.type(page.getByLabelText('Marco conquistado'), 'Derrotaram o dragão');
    await userEvent.click(page.getByRole('button', { name: 'Adicionar item' }));
    await userEvent.type(page.getByLabelText(/Nome do item/), 'Poção de cura');
    await userEvent.clear(page.getByLabelText(/Quantidade/));
    await userEvent.type(page.getByLabelText(/Quantidade/), '2');
    await userEvent.type(page.getByLabelText(/Nota/), 'Vermelha');
    await userEvent.selectOptions(page.getByLabelText('Destinatário'), 'mira');
    await userEvent.click(page.getByRole('button', { name: 'Ver prévia' }));
    await expect(page.getByText(/Marco registrado: “Derrotaram o dragão”/)).toBeVisible();
    await expect(page.getByRole('list', { name: 'Marcos por personagem' })).toHaveTextContent('Mira: 2 marcos pendentes de evolução');
    await expect(page.getByRole('list', { name: 'Itens por destinatário' })).toHaveTextContent('Poção de cura ×2 para Mira — Vermelha');
  },
};

export const ErroNoFormulario: Story = {
  name: 'Revisão sem dados mostra o erro',
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region);
    await userEvent.click(page.getByRole('button', { name: 'Ver prévia' }));
    await expect(page.getByRole('alert')).toHaveTextContent('Selecione ao menos um personagem.');
  },
};

export const ErroDoServidor: Story = {
  name: 'Prévia com erro do servidor',
  args: { error: 'A campanha chegou ao limite de 500 itens.' },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region);
    await userEvent.click(page.getByRole('checkbox', { name: /Kaelen/ }));
    await userEvent.click(page.getByRole('radio', { name: 'Marco' }));
    await userEvent.type(page.getByLabelText('Marco conquistado'), 'Sessão concluída');
    await userEvent.click(page.getByRole('button', { name: 'Ver prévia' }));
    await expect(page.getByRole('alert')).toHaveTextContent('A campanha chegou ao limite de 500 itens.');
    await expect(page.getByRole('button', { name: 'Confirmar distribuição' })).toBeEnabled();
  },
};

export const CamposBloqueados: Story = {
  name: 'Envio em andamento bloqueia o formulário',
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    const page = within(region);
    await expect(page.getByRole('checkbox', { name: /Kaelen/ })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Ver prévia' })).toBeDisabled();
  },
};

export const SemPersonagens: Story = {
  args: { characters: [] },
  play: async ({ canvasElement }) => {
    const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
    await expect(within(region).getByText('Esta campanha ainda não tem personagens.')).toBeVisible();
  },
};

export const PiorCaso: Story = {
  args: {
    characters: [
      { id: 'long', name: 'Wolfeschlegelsteinhausenbergerdorffwelchevoralternwarengewissenhaftschaferswesen', ownerName: 'Daniel de Alencar Figueiredo', level: 20, experience: 355000, pendingMilestones: 3 },
    ],
  },
};
