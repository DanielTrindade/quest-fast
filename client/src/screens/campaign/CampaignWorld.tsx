import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Compass } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from '@tanstack/react-router';
import type { WorldEntryType, WorldEntryView, WorldListResponse } from '@quest-fast/shared';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { Surface } from '../../components/Surface';
import { WorldEntryDetail } from '../../components/WorldEntryDetail';
import { WorldEntryList } from '../../components/WorldEntryList';
import { ApiError, api } from '../../lib/api';
import { cn } from '../../lib/utils';
import { worldEntryKey, worldKey } from '../../lib/world-cache';
import { CampaignPage } from './CampaignPage';
import { errorMessage, useCampaignScreen } from './campaign-screen';
import { WorldEntryFormDialog } from './WorldEntryFormDialog';
import type { HintStop } from '../../components/ScreenHint';
import { FirstVisitHint } from '../Onboarding';

const MASTER_WORLD_STOPS: HintStop[] = [
  {
    target: 'world-list',
    title: 'NPCs, locais, quests e diário',
    body: 'Cada aba é um tipo. Toda entrada nova nasce "Só o mestre": nada chega à mesa antes de você decidir.',
  },
  {
    target: 'world-list',
    title: 'Quem vê cada entrada',
    body: 'O selo em cada linha diz se ela é só sua, de alguns jogadores ou de todos. Ao abrir uma entrada, as notas na área tracejada continuam só suas, mesmo depois de revelar.',
  },
];

/**
 * Waits for the campaign, so the hint knows which side of the table it talks
 * to; none in an archived one. Every stop points at the list, and the hint
 * shows only while the list is on screen: on a phone an open entry hides it.
 */
function WorldHint({ campaignId, listShown }: { campaignId: string; listShown: boolean }) {
  const { campaign, isMaster, archived } = useCampaignScreen(campaignId);
  if (!campaign.isSuccess || archived || !listShown) return null;
  return isMaster
    ? <FirstVisitHint hint="world" title="Primeira vez no Mundo?" stops={MASTER_WORLD_STOPS}
        intro="Aqui você guarda o mundo da campanha e decide o que a mesa já sabe." />
    : <FirstVisitHint hint="world" title="Primeira vez no Mundo?" stops={PLAYER_WORLD_STOPS}
        intro="Aqui fica o que a mesa já descobriu sobre o mundo da campanha." />;
}

const PLAYER_WORLD_STOPS: HintStop[] = [
  {
    target: 'world-list',
    title: 'O que a mesa já descobriu',
    body: 'NPCs, locais, quests e o diário da campanha aparecem aqui à medida que o mestre revela.',
  },
];

const LIST = 'list';

type Editing = { entry: WorldEntryView | null; type: WorldEntryType } | null;

function initialWorldState({ initialType, initialEntryId, createJournal }: {
  initialType?: WorldEntryType;
  initialEntryId?: string;
  createJournal: boolean;
}) {
  return {
    type: initialType ?? ('npc' as WorldEntryType),
    selectedId: initialEntryId ?? null,
    editing: createJournal ? { entry: null, type: 'journal' } as Editing : null,
  };
}

function useWorldSearchState({ initialType, initialEntryId, createJournal }: {
  initialType?: WorldEntryType;
  initialEntryId?: string;
  createJournal: boolean;
}) {
  const [initial] = useState(() => initialWorldState({ initialType, initialEntryId, createJournal }));
  const [type, setType] = useState<WorldEntryType>(initial.type);
  const [selectedId, setSelectedId] = useState<string | null>(initial.selectedId);
  const [editing, setEditing] = useState<Editing>(initial.editing);
  const [previousSearch, setPreviousSearch] = useState({ initialType, initialEntryId, createJournal });
  if (previousSearch.initialType !== initialType || previousSearch.initialEntryId !== initialEntryId || previousSearch.createJournal !== createJournal) {
    setPreviousSearch({ initialType, initialEntryId, createJournal });
    if (initialType) setType(initialType);
    if (createJournal) {
      setType('journal');
      setEditing({ entry: null, type: 'journal' });
    }
    if (initialEntryId) setSelectedId(initialEntryId);
  }
  return { type, setType, selectedId, setSelectedId, editing, setEditing };
}

function WorldSearchCleanup({ campaignId, initialType, initialEntryId, createJournal }: {
  campaignId: string;
  initialType?: WorldEntryType;
  initialEntryId?: string;
  createJournal: boolean;
}) {
  if (!createJournal && initialEntryId === undefined) return null;
  return (
    <Navigate
      to="/campaigns/$campaignId/world"
      params={{ campaignId }}
      search={initialType ? { type: initialType } : {}}
      replace
    />
  );
}

function EntryPanel({ campaignId, entryId, writable, viewerNames, onEdit, onDeleted }: {
  campaignId: string;
  entryId: string;
  /** The master in a campaign that still writes; archived, the master reads like everyone (#197). */
  writable: boolean;
  viewerNames: Record<string, string>;
  onEdit: (entry: WorldEntryView) => void;
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const entry = useQuery({
    queryKey: worldEntryKey(campaignId, entryId),
    queryFn: () => api.worldEntry(campaignId, entryId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteWorldEntry(campaignId, entryId),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: worldEntryKey(campaignId, entryId) });
      // The row leaves the list now, not when the refetch lands: nothing can take the focus to it.
      queryClient.setQueryData<WorldListResponse>(worldKey(campaignId), (list) =>
        list && { ...list, entries: list.entries.filter((item) => item.id !== entryId) });
      void queryClient.invalidateQueries({ queryKey: worldKey(campaignId) });
      onDeleted();
    },
  });

  if (entry.isPending) return <Skeleton shape="panel" label="Carregando o mundo…" />;
  if (entry.isError) {
    // Hidden again, or deleted, while it was open: the server answers as if it never existed.
    const gone = entry.error instanceof ApiError && entry.error.status === 404;
    return (
      <p role={gone ? 'status' : 'alert'} className={cn('m-0', gone ? 'text-text-secondary' : 'text-danger-text')}>
        {gone ? 'Esta entrada não está mais disponível.' : errorMessage(entry.error)}
      </p>
    );
  }
  const view = entry.data.entry;
  return (
    <WorldEntryDetail
      key={view.id}
      entry={view}
      viewerNames={viewerNames}
      onEdit={writable ? () => onEdit(view) : undefined}
      onDelete={writable ? () => remove.mutate() : undefined}
      deleting={remove.isPending}
      deleteError={remove.isError ? errorMessage(remove.error) : undefined}
    />
  );
}

/**
 * The world of the campaign: NPCs, places, quests and session journals. Every
 * member reads what the server lets them; only the master writes. On a phone
 * the open entry takes the place of the list, with a way back.
 */
export function CampaignWorld({ campaignId, initialType, initialEntryId, createJournal = false }: {
  campaignId: string;
  initialType?: WorldEntryType;
  initialEntryId?: string;
  createJournal?: boolean;
}) {
  const { campaign, isMaster, masterWrites } = useCampaignScreen(campaignId);
  const queryClient = useQueryClient();
  const { type, setType, selectedId, setSelectedId, editing, setEditing } = useWorldSearchState({ initialType, initialEntryId, createJournal });
  const listRef = useRef<HTMLElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  // On a phone the entry takes the list's place: the focus has to follow it
  // there and back, or it falls to the page with the hidden button. `LIST`
  // sends it to the list itself, for an entry that no longer has a row.
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (selectedId) {
      // `offsetParent` is null while the button is hidden: the side-by-side layout keeps the focus on the list.
      if (backRef.current?.offsetParent) backRef.current.focus();
      return;
    }
    const id = returnTo.current;
    returnTo.current = null;
    if (!id) return;
    const row = id === LIST ? null : listRef.current?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(id)}"]`);
    // The entry may be gone (deleted, hidden): the list itself takes the focus.
    (row ?? listRef.current)?.focus();
  }, [selectedId]);
  const backToList = () => {
    returnTo.current = selectedId;
    setSelectedId(null);
  };
  const afterDelete = () => {
    returnTo.current = LIST;
    setSelectedId(null);
  };

  const entries = useQuery({ queryKey: worldKey(campaignId), queryFn: () => api.worldEntries(campaignId) });
  const members = useQuery({
    queryKey: ['members', campaignId],
    queryFn: () => api.members(campaignId),
    enabled: isMaster,
  });
  const players = (members.data?.members ?? [])
    .filter((member) => member.role === 'player')
    .map((member) => ({ userId: member.userId, name: member.name }));
  const playersStatus = members.isError ? 'error' : members.isSuccess ? 'ready' : 'loading';
  const viewerNames = Object.fromEntries(players.map((player) => [player.userId, player.name]));

  const saved = (entry: WorldEntryView) => {
    queryClient.setQueryData(worldEntryKey(campaignId, entry.id), { entry });
    void queryClient.invalidateQueries({ queryKey: worldKey(campaignId) });
    setEditing(null);
    setType(entry.type);
    setSelectedId(entry.id);
  };

  return (
    <CampaignPage campaign={campaign} title="Mundo">
      <WorldSearchCleanup campaignId={campaignId} initialType={initialType} initialEntryId={initialEntryId} createJournal={createJournal} />
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <section ref={listRef} tabIndex={-1} aria-label="Entradas do mundo" data-hint="world-list" className={cn('min-w-0 rounded-panel', selectedId && 'max-lg:hidden')}>
          {entries.isPending ? (
            <Skeleton shape="panel" label="Carregando o mundo…" />
          ) : entries.isError ? (
            <p role="alert" className="m-0 text-danger-text">{errorMessage(entries.error)}</p>
          ) : (
            <WorldEntryList
              entries={entries.data.entries}
              type={type}
              onTypeChange={setType}
              onOpen={setSelectedId}
              onCreate={masterWrites ? (next) => setEditing({ entry: null, type: next }) : undefined}
              selectedId={selectedId ?? undefined}
            />
          )}
        </section>

        <Surface className={cn('grid min-w-0 gap-4', !selectedId && 'max-lg:hidden')}>
          {selectedId ? (
            <>
              <Button ref={backRef} variant="ghost" type="button" className="justify-self-start lg:hidden" onClick={backToList}>
                <ArrowLeft size={18} aria-hidden="true" /> Voltar à lista
              </Button>
              <EntryPanel campaignId={campaignId} entryId={selectedId} writable={masterWrites} viewerNames={viewerNames}
                onEdit={(entry) => setEditing({ entry, type: entry.type })} onDeleted={afterDelete} />
            </>
          ) : (
            <EmptyState icon={Compass} title="Escolha uma entrada"
              description="O texto, a imagem e, para o mestre, as notas aparecem aqui." action={null} />
          )}
        </Surface>
      </div>

      {editing && masterWrites && (
        <WorldEntryFormDialog campaignId={campaignId} entry={editing.entry} type={editing.type} players={players}
          playersStatus={playersStatus} onRetryPlayers={() => void members.refetch()}
          onClose={() => setEditing(null)} onSaved={saved} />
      )}
      <WorldHint campaignId={campaignId} listShown={selectedId === null} />
    </CampaignPage>
  );
}
