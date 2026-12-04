import { useState, type CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { WorldEntryType } from '@quest-fast/shared';
import { Markdown } from '../components/Markdown';
import { WorldEntryDetail } from '../components/WorldEntryDetail';
import { WorldEntryForm } from '../components/WorldEntryForm';
import { WorldEntryList } from '../components/WorldEntryList';
import { page } from '../components/layout-styles';
import { forPlayer, gorvan, handout, journal, playerSummaries, quest, worldPlayers, worldSummaries } from './fixtures/world';

const regions = (canvasElement: HTMLElement) => within(canvasElement).getAllByRole('region', { name: /^Tema / });

// --- Markdown -------------------------------------------------------------

const markdownMeta = {
  title: 'Componentes/Mundo',
  component: Markdown,
  args: { text: gorvan.body },
  decorators: [(Story) => <div style={{ maxWidth: 640 }}><Story /></div>],
} satisfies Meta<typeof Markdown>;
export default markdownMeta;
type MarkdownStory = StoryObj<typeof markdownMeta>;

export const TextoDaMesa: MarkdownStory = {
  name: 'Markdown: texto da mesa',
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    const link = within(region).getByRole('link', { name: 'guia de Phandalin' });
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  },
};

export const HtmlComoTexto: MarkdownStory = {
  name: 'Markdown: HTML e links perigosos',
  args: {
    text: [
      'Antes <script>window.__hacked = true</script> depois.',
      '',
      '<img src=x onerror="window.__hacked = true">',
      '',
      '[clique aqui](javascript:alert(1)) e ![mapa](https://example.com/mapa.png)',
    ].join('\n'),
  },
  play: async ({ canvasElement }) => {
    for (const region of regions(canvasElement)) {
      const box = within(region);
      await expect(region.querySelector('script')).toBeNull();
      await expect(region.querySelector('[data-slot="markdown"] img')).toBeNull();
      await expect(box.getByText(/<script>window.__hacked = true<\/script>/)).toBeVisible();
      // A javascript: link loses its target; an image in the text becomes a link.
      await expect(box.queryByRole('link', { name: 'clique aqui' })).toBeNull();
      await expect(box.getByRole('link', { name: 'mapa (imagem externa)' })).toHaveAttribute('href', 'https://example.com/mapa.png');
    }
    await expect((window as { __hacked?: boolean }).__hacked).toBeUndefined();
  },
};

// --- Lista ----------------------------------------------------------------

function ListFrame(props: Omit<Parameters<typeof WorldEntryList>[0], 'type' | 'onTypeChange'> & { initialType?: WorldEntryType }) {
  const [type, setType] = useState<WorldEntryType>(props.initialType ?? 'npc');
  return <div style={{ maxWidth: 560 }}><WorldEntryList {...props} type={type} onTypeChange={setType} /></div>;
}

export const ListaMestre: MarkdownStory = {
  name: 'Lista: mestre',
  render: () => <ListFrame entries={worldSummaries} onOpen={fn()} onCreate={fn()} selectedId="gorvan" />,
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    const list = within(region);
    await expect(list.getByText('Só o mestre')).toBeVisible();
    await userEvent.click(list.getByRole('tab', { name: 'Quests' }));
    const titles = list.getAllByRole('listitem').map((item) => item.textContent ?? '');
    await expect(titles[0]).toContain('Resgatar Gundren');
    await expect(titles[2]).toContain('Falhou');
  },
};

export const ListaJogador: MarkdownStory = {
  name: 'Lista: jogador',
  render: () => <ListFrame entries={playerSummaries} onOpen={fn()} initialType="location" />,
  play: async ({ canvasElement }) => {
    for (const region of regions(canvasElement)) {
      const list = within(region);
      await expect(list.queryByRole('button', { name: /Nova entrada/ })).toBeNull();
      await expect(list.getByText('Revelada a você')).toBeVisible();
    }
  },
};

export const ListaDiario: MarkdownStory = {
  name: 'Lista: diário em ordem cronológica',
  render: () => <ListFrame entries={playerSummaries} onOpen={fn()} initialType="journal" />,
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    const items = within(region).getAllByRole('listitem').map((item) => item.textContent ?? '');
    await expect(items[0]).toContain('13/11/2026');
    await expect(items[1]).toContain('20/11/2026');
  },
};

export const ListaVazia: MarkdownStory = {
  name: 'Lista: vazia (mestre)',
  render: () => <ListFrame entries={[]} onOpen={fn()} onCreate={fn()} />,
};

export const ListaBusca: MarkdownStory = {
  name: 'Lista: busca sem acento',
  render: () => <ListFrame entries={worldSummaries} onOpen={fn()} onCreate={fn()} />,
  play: async ({ canvasElement }) => {
    for (const region of regions(canvasElement)) {
      const list = within(region);
      await userEvent.type(list.getByRole('searchbox', { name: 'Buscar pelo título' }), 'gorvan');
      await expect(list.getAllByRole('listitem')).toHaveLength(1);
      await userEvent.clear(list.getByRole('searchbox', { name: 'Buscar pelo título' }));
      await userEvent.type(list.getByRole('searchbox', { name: 'Buscar pelo título' }), 'beholder');
      await expect(list.getByRole('status')).toHaveTextContent('Nenhuma entrada com “beholder” no título.');
    }
  },
};

// --- Detalhe ----------------------------------------------------------------

const names = Object.fromEntries(worldPlayers.map((player) => [player.userId, player.name]));

export const DetalheMestre: MarkdownStory = {
  name: 'Detalhe: mestre, com notas',
  render: () => <div style={{ maxWidth: 640 }}><WorldEntryDetail entry={gorvan} viewerNames={names} onEdit={fn()} onDelete={fn()} /></div>,
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    const notes = within(region).getByRole('region', { name: 'Notas do mestre' });
    await expect(notes).toHaveTextContent('Só você vê isto');
  },
};

export const DetalheJogador: MarkdownStory = {
  name: 'Detalhe: jogador, revelada a ele',
  render: () => <div style={{ maxWidth: 640 }}><WorldEntryDetail entry={forPlayer(handout)} /></div>,
  play: async ({ canvasElement }) => {
    for (const region of regions(canvasElement)) {
      const detail = within(region);
      await expect(detail.getByText('Revelada a você')).toBeVisible();
      await expect(detail.queryByRole('region', { name: 'Notas do mestre' })).toBeNull();
      await expect(detail.queryByRole('button', { name: /Editar/ })).toBeNull();
    }
  },
};

export const DetalheRevelada: MarkdownStory = {
  name: 'Detalhe: mestre, revelada a alguns',
  render: () => <div style={{ maxWidth: 640 }}><WorldEntryDetail entry={handout} viewerNames={names} onEdit={fn()} onDelete={fn()} /></div>,
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    await expect(within(region).getByText('Revelada a Rafael, Bruna.')).toBeVisible();
  },
};

export const DetalheQuestEDiario: MarkdownStory = {
  name: 'Detalhe: quest e diário',
  render: () => (
    <div style={{ maxWidth: 640 }} className="grid gap-8">
      <WorldEntryDetail entry={forPlayer(quest)} />
      <WorldEntryDetail entry={journal} />
    </div>
  ),
};

const onDelete = fn();
export const DetalheExcluir: MarkdownStory = {
  name: 'Detalhe: excluir pede confirmação',
  render: () => <div style={{ maxWidth: 640 }}><WorldEntryDetail entry={quest} onEdit={fn()} onDelete={onDelete} /></div>,
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    const detail = within(region);
    await userEvent.click(detail.getByRole('button', { name: 'Excluir' }));
    await expect(detail.getByText(/A entrada some para toda a mesa/)).toBeVisible();
    await expect(onDelete).not.toHaveBeenCalled();
    await userEvent.click(detail.getByRole('button', { name: 'Excluir entrada' }));
    await expect(onDelete).toHaveBeenCalled();
  },
};

// --- Formulário ----------------------------------------------------------------

const frameStyle: CSSProperties = {
  maxWidth: 720,
  maxHeight: 640,
  overflow: 'auto',
  padding: 24,
  background: 'var(--color-surface-overlay)',
  border: '1px solid var(--color-border-subtle)',
  borderRadius: 10,
  '--qf-dialog-pad': '24px',
} as CSSProperties;

function FormFrame(props: Partial<Parameters<typeof WorldEntryForm>[0]>) {
  return (
    <div data-slot="page" className={page} style={frameStyle}>
      <WorldEntryForm entry={null} players={worldPlayers} onSubmit={fn()} onRequestClose={fn()}
        uploadImage={async () => ({ id: 'asset-novo', url: '/portraits/elara-example.png' })} {...props} />
    </div>
  );
}

export const FormNova: MarkdownStory = {
  name: 'Formulário: nova entrada',
  render: () => <FormFrame />,
};

const onSubmit = fn();
export const FormEnvio: MarkdownStory = {
  name: 'Formulário: revelar a alguns',
  render: () => <FormFrame type="quest" onSubmit={onSubmit} />,
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    const form = within(region);
    await userEvent.type(form.getByRole('textbox', { name: /^Título/ }), 'Achar a Mina Perdida');
    await userEvent.click(form.getByRole('radio', { name: 'Alguns jogadores' }));
    await userEvent.click(form.getByRole('checkbox', { name: 'Bruna' }));
    await userEvent.click(form.getByRole('button', { name: 'Criar entrada' }));
    await expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      type: 'quest', title: 'Achar a Mina Perdida', questStatus: 'active', visibility: 'some', viewerIds: ['u-bruna'], sessionDate: null,
    }));
    region.querySelector('[data-slot="page"]')?.scrollTo(0, 0);
  },
};

export const FormErros: MarkdownStory = {
  name: 'Formulário: erros por campo',
  render: () => <FormFrame type="journal" onSubmit={onSubmit} />,
  play: async ({ canvasElement }) => {
    for (const region of regions(canvasElement)) {
      const form = within(region);
      await userEvent.click(form.getByRole('button', { name: 'Criar entrada' }));
      await expect(form.getByText('Informe o título.')).toBeVisible();
      await expect(form.getByText('Informe a data da sessão.')).toBeVisible();
    }
  },
};

export const FormEdicao: MarkdownStory = {
  name: 'Formulário: edição',
  render: () => <FormFrame entry={handout} />,
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    const form = within(region);
    await expect(form.getByText(/não muda depois de criada/)).toBeVisible();
    await expect(form.getByRole('checkbox', { name: 'Rafael' })).toBeChecked();
    await expect(form.getByRole('checkbox', { name: /Caio/ })).not.toBeChecked();
  },
};

export const FormSalvando: MarkdownStory = {
  name: 'Formulário: salvando, com erro',
  render: () => <FormFrame entry={gorvan} pending submitError="Não foi possível salvar. Tente de novo." />,
};

const onRetryPlayers = fn();
const onSubmitBlocked = fn();
export const FormJogadoresErro: MarkdownStory = {
  name: 'Formulário: jogadores não carregaram',
  render: () => (
    <FormFrame entry={handout} players={[]} playersStatus="error" onRetryPlayers={onRetryPlayers} onSubmit={onSubmitBlocked} />
  ),
  play: async ({ canvasElement }) => {
    const [region] = regions(canvasElement);
    const form = within(region);
    await expect(form.getByText('Não foi possível carregar os jogadores da campanha.')).toBeVisible();
    await userEvent.click(form.getByRole('button', { name: 'Tentar novamente' }));
    await expect(onRetryPlayers).toHaveBeenCalled();
    await userEvent.click(form.getByRole('button', { name: 'Salvar alterações' }));
    await expect(onSubmitBlocked).not.toHaveBeenCalled();
    region.querySelector('[data-slot="page"]')?.scrollTo(0, 0);
  },
};
