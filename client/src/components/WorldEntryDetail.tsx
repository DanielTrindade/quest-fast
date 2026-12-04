import { useState } from 'react';
import { PencilSimple, Trash, Warning } from '@phosphor-icons/react';
import type { WorldEntryView } from '@quest-fast/shared';
import { QUEST_STATUS_LABELS, WORLD_TYPE_LABELS, formatSessionDate } from '../lib/world-labels';
import { Button } from './Button';
import { Markdown } from './Markdown';
import { Surface } from './Surface';
import { WorldVisibilityBadge } from './WorldVisibilityBadge';
import { Badge } from './ui/badge';

function EntryMeta({ entry }: { entry: WorldEntryView }) {
  return (
    <div className="flex flex-wrap items-center gap-2 empty:hidden">
      {entry.type === 'quest' && entry.questStatus && (
        <Badge variant={entry.questStatus === 'active' ? 'accent' : 'outline'}>{QUEST_STATUS_LABELS[entry.questStatus]}</Badge>
      )}
      {entry.type === 'journal' && entry.sessionDate && (
        <span className="text-small text-text-secondary">
          Sessão de <span className="font-mono tabular-nums">{formatSessionDate(entry.sessionDate)}</span>
        </span>
      )}
      <WorldVisibilityBadge visibility={entry.visibility} master={entry.master !== null} />
    </div>
  );
}

/** For the master: who a `some` entry is revealed to. */
function RevealedTo({ viewerIds, viewerNames }: { viewerIds: string[]; viewerNames: Record<string, string> }) {
  const names = viewerIds.map((id) => viewerNames[id] ?? 'Jogador que saiu');
  return (
    <p className="m-0 text-small text-text-secondary">
      {names.length > 0 ? `Revelada a ${names.join(', ')}.` : 'Ainda não revelada a ninguém: só você vê.'}
    </p>
  );
}

function EntryActions({ title, onEdit, onDelete, deleting, deleteError }: {
  title: string;
  onEdit?: () => void;
  onDelete?: () => void;
  deleting: boolean;
  deleteError?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <footer className="grid gap-2 border-t border-border pt-4">
      {deleteError && <p role="alert" className="m-0 text-small text-danger-text">{deleteError}</p>}
      {confirming ? (
        <div role="group" aria-label="Excluir entrada" className="grid gap-2">
          <p className="m-0 flex items-center gap-2 text-small text-danger-text">
            <Warning size={18} weight="fill" aria-hidden="true" />
            Excluir “{title}”? A entrada some para toda a mesa e não volta.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setConfirming(false)}>Manter</Button>
            <Button variant="danger" type="button" loading={deleting} onClick={onDelete}>Excluir entrada</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          {onDelete && (
            <Button variant="ghost" type="button" onClick={() => setConfirming(true)}>
              <Trash size={18} aria-hidden="true" /> Excluir
            </Button>
          )}
          {onEdit && (
            <Button variant="secondary" type="button" onClick={onEdit}>
              <PencilSimple size={18} aria-hidden="true" /> Editar
            </Button>
          )}
        </div>
      )}
    </footer>
  );
}

/**
 * One entry of the world as the viewer received it. The master's notes and
 * who sees the entry only exist on `entry.master`, which the server fills for
 * the master alone; the actions come only when the consumer passes them.
 * Deleting asks first, in place.
 */
export function WorldEntryDetail({ entry, viewerNames = {}, onEdit, onDelete, deleting = false, deleteError }: {
  entry: WorldEntryView;
  /** Names of the players a `some` entry is revealed to, for the master. */
  viewerNames?: Record<string, string>;
  onEdit?: () => void;
  onDelete?: () => void;
  deleting?: boolean;
  deleteError?: string;
}) {
  const { master } = entry;
  const emptyText = master ? 'Sem texto para a mesa.' : 'O mestre ainda não escreveu nada aqui.';

  return (
    <article className="grid min-w-0 content-start gap-4" aria-labelledby={`world-entry-${entry.id}`}>
      {entry.imageUrl && (
        <img src={entry.imageUrl} alt={`Imagem de ${entry.title}`}
          className="max-h-80 w-full rounded-panel border border-border object-cover" />
      )}
      <header className="grid gap-2">
        <p className="m-0 text-small text-text-secondary">{WORLD_TYPE_LABELS[entry.type]}</p>
        <h2 id={`world-entry-${entry.id}`} className="m-0 font-display text-h1 font-semibold [overflow-wrap:anywhere]">{entry.title}</h2>
        <EntryMeta entry={entry} />
        {master && entry.visibility === 'some' && <RevealedTo viewerIds={master.viewerIds} viewerNames={viewerNames} />}
      </header>

      {entry.body ? <Markdown text={entry.body} /> : <p className="m-0 text-text-secondary">{emptyText}</p>}

      {master?.gmNotes && (
        <Surface variant="secret" role="region" aria-label="Notas do mestre">
          <Markdown text={master.gmNotes} />
        </Surface>
      )}

      {(onEdit || onDelete) && (
        <EntryActions title={entry.title} onEdit={onEdit} onDelete={onDelete} deleting={deleting} deleteError={deleteError} />
      )}
    </article>
  );
}
