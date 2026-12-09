import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { CampaignSummary } from '@quest-fast/shared';
import { CampaignList } from '../components/CampaignList';

const JOINED = '2026-10-02T21:00:00.000Z';
const ARCHIVED = '2026-12-01T21:00:00.000Z';

const phandalin: CampaignSummary = { id: 'phandalin', name: 'Ecos de Phandalin', description: 'A mina perdida, quinzenal aos sábados.', role: 'master', joinedAt: JOINED, archivedAt: null };
const barovia: CampaignSummary = { id: 'barovia', name: 'A névoa de Baróvia', description: '', role: 'player', joinedAt: JOINED, archivedAt: null };
const mistake: CampaignSummary = { id: 'engano', name: 'Mesa criada por engano', description: '', role: 'master', joinedAt: JOINED, archivedAt: ARCHIVED };
const ended: CampaignSummary = { id: 'krynn', name: 'Dragões de Krynn', description: 'Terminou no nível 12, com o dragão azul.', role: 'player', joinedAt: JOINED, archivedAt: ARCHIVED };

const meta = {
  title: 'Componentes/CampaignList',
  component: CampaignList,
  args: { campaigns: [phandalin, barovia, mistake, ended], onNavigate: fn() },
  decorators: [(Story) => <div style={{ maxWidth: 720 }}><Story /></div>],
} satisfies Meta<typeof CampaignList>;
export default meta;
type Story = StoryObj<typeof meta>;

function firstTheme(canvasElement: HTMLElement) {
  const [region] = within(canvasElement).getAllByRole('region', { name: /^Tema / });
  return within(region);
}

export const AbertasEArquivadas: Story = {
  name: 'Abertas e arquivadas',
  play: async ({ canvasElement, args }) => {
    const list = firstTheme(canvasElement);
    const toggle = list.getByRole('button', { name: 'Arquivadas (2)' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(list.queryByRole('link', { name: /Mesa criada por engano/ })).not.toBeInTheDocument();

    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const archived = list.getByRole('link', { name: /Mesa criada por engano/ });
    await expect(archived).toHaveTextContent('Arquivada em');

    await userEvent.click(list.getByRole('link', { name: /Ecos de Phandalin/ }));
    await expect(args.onNavigate).toHaveBeenCalledWith('/campaigns/phandalin');
  },
};

export const SoAbertas: Story = {
  name: 'Só abertas',
  args: { campaigns: [phandalin, barovia] },
  play: async ({ canvasElement }) => {
    await expect(firstTheme(canvasElement).queryByRole('button', { name: /Arquivadas/ })).not.toBeInTheDocument();
  },
};

export const SoArquivadas: Story = {
  name: 'Só arquivadas',
  args: { campaigns: [mistake] },
  play: async ({ canvasElement }) => {
    const list = firstTheme(canvasElement);
    await expect(list.getByText('Nenhuma mesa aberta. As arquivadas estão logo abaixo.')).toBeVisible();
    await userEvent.click(list.getByRole('button', { name: 'Arquivadas (1)' }));
    await expect(list.getByRole('link', { name: /Mesa criada por engano/ })).toBeVisible();
  },
};

export const PiorCaso: Story = {
  name: 'Pior caso',
  args: {
    campaigns: [
      { ...phandalin, name: 'Ecos de Phandalin: a Mina Perdida de Phandelver e os Segredos da Ordem do Manto', description: 'x'.repeat(500) },
      ...Array.from({ length: 12 }, (_, index): CampaignSummary => ({
        ...mistake, id: `a${index}`, name: index % 2 ? '🐉Campanhacomumnomequenãoacabanuncaporquealguémesqueceudeusarespaços' : `Teste ${index + 1}`,
      })),
    ],
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(firstTheme(canvasElement).getByRole('button', { name: 'Arquivadas (12)' }));
  },
};
