import { useState } from 'react';
import { ArrowLeft, Compass } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorldEntryType, WorldEntryView } from '@quest-fast/shared';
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

type Editing = { entry: WorldEntryView | null; type: WorldEntryType } | null;

function EntryPanel({ campaignId, entryId, isMaster, viewerNames, onEdit, onDeleted }: {
  campaignId: string;
  entryId: string;
  isMaster: boolean;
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
      onEdit={isMaster ? () => onEdit(view) : undefined}
      onDelete={isMaster ? () => remove.mutate() : undefined}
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
export function CampaignWorld({ campaignId }: { campaignId: string }) {
  const { campaign, isMaster } = useCampaignScreen(campaignId);
  const queryClient = useQueryClient();
  const [type, setType] = useState<WorldEntryType>('npc');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);

  const entries = useQuery({ queryKey: worldKey(campaignId), queryFn: () => api.worldEntries(campaignId) });
  const members = useQuery({
    queryKey: ['members', campaignId],
    queryFn: () => api.members(campaignId),
    enabled: isMaster,
  });
  const players = (members.data?.members ?? [])
    .filter((member) => member.role === 'player')
    .map((member) => ({ userId: member.userId, name: member.name }));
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
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <section aria-label="Entradas do mundo" className={cn('min-w-0', selectedId && 'max-lg:hidden')}>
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
              onCreate={isMaster ? (next) => setEditing({ entry: null, type: next }) : undefined}
              selectedId={selectedId ?? undefined}
            />
          )}
        </section>

        <Surface className={cn('grid min-w-0 gap-4', !selectedId && 'max-lg:hidden')}>
          {selectedId ? (
            <>
              <Button variant="ghost" type="button" className="justify-self-start lg:hidden" onClick={() => setSelectedId(null)}>
                <ArrowLeft size={18} aria-hidden="true" /> Voltar à lista
              </Button>
              <EntryPanel campaignId={campaignId} entryId={selectedId} isMaster={isMaster} viewerNames={viewerNames}
                onEdit={(entry) => setEditing({ entry, type: entry.type })} onDeleted={() => setSelectedId(null)} />
            </>
          ) : (
            <EmptyState icon={Compass} title="Escolha uma entrada"
              description="O texto, a imagem e, para o mestre, as notas aparecem aqui." action={null} />
          )}
        </Surface>
      </div>

      {editing && (
        <WorldEntryFormDialog campaignId={campaignId} entry={editing.entry} type={editing.type} players={players}
          onClose={() => setEditing(null)} onSaved={saved} />
      )}
    </CampaignPage>
  );
}
