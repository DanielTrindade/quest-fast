import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { WorldEntryInput, WorldEntryType, WorldEntryView } from '@quest-fast/shared';
import { Dialog } from '../../components/Dialog';
import { WorldEntryForm, type PlayersStatus, type WorldEntryFormHandle, type WorldPlayer } from '../../components/WorldEntryForm';
import { dialogWide } from '../../components/layout-styles';
import { api } from '../../lib/api';
import { errorMessage } from './campaign-screen';

/**
 * Dialog shell and saving for the master's world editor. The form owns the
 * fields, the validation and the discard guard; Radix close attempts go
 * through it.
 */
export function WorldEntryFormDialog({ campaignId, entry, type, players, playersStatus, onRetryPlayers, onClose, onSaved }: {
  campaignId: string;
  entry: WorldEntryView | null;
  type: WorldEntryType;
  players: WorldPlayer[];
  playersStatus: PlayersStatus;
  onRetryPlayers: () => void;
  onClose: () => void;
  onSaved: (saved: WorldEntryView) => void;
}) {
  const formRef = useRef<WorldEntryFormHandle>(null);
  const save = useMutation({
    // The type goes along on an edit too: the server accepts it while it is unchanged.
    mutationFn: (input: WorldEntryInput) =>
      entry ? api.updateWorldEntry(campaignId, entry.id, input) : api.createWorldEntry(campaignId, input),
    onSuccess: (response) => onSaved(response.entry),
  });

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) formRef.current?.requestClose();
      }}
      className={dialogWide}
      title={entry ? `Editar ${entry.title}` : 'Nova entrada do mundo'}
      description="Escreva para a mesa e guarde nas notas o que só você deve saber. Uma entrada nova começa visível só para você."
    >
      <WorldEntryForm
        ref={formRef}
        entry={entry}
        type={type}
        players={players}
        playersStatus={playersStatus}
        onRetryPlayers={onRetryPlayers}
        pending={save.isPending}
        submitError={save.isError ? errorMessage(save.error) : undefined}
        onSubmit={(input) => save.mutate(input)}
        onRequestClose={onClose}
        uploadImage={async (file) => (await api.uploadAsset(campaignId, file)).asset}
      />
    </Dialog>
  );
}
