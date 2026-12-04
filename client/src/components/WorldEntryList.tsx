import { useState } from 'react';
import { BookOpenText, Compass, MapTrifold, Plus, UserCircle, type Icon } from '@phosphor-icons/react';
import { WORLD_ENTRY_TYPES, type WorldEntrySummary, type WorldEntryType } from '@quest-fast/shared';
import { QUEST_STATUS_LABELS, WORLD_TYPE_TABS, formatSessionDate, searchKey, titleMatches } from '../lib/world-labels';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { Field } from './Field';
import { WorldVisibilityBadge } from './WorldVisibilityBadge';
import { Badge } from './ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';

const WORLD_TYPE_ICONS: Record<WorldEntryType, Icon> = {
  npc: UserCircle,
  location: MapTrifold,
  quest: Compass,
  journal: BookOpenText,
};

const EMPTY: Record<WorldEntryType, { title: string; master: string; player: string }> = {
  npc: {
    title: 'Nenhum NPC ainda',
    master: 'Guarde quem a mesa encontra: nome, retrato, o que os jogadores sabem e o que só você sabe.',
    player: 'Os NPCs que o mestre revelar aparecem aqui.',
  },
  location: {
    title: 'Nenhum local ainda',
    master: 'Vilas, masmorras e tavernas, com uma ilustração e as notas que você quiser esconder.',
    player: 'Os locais que o mestre revelar aparecem aqui.',
  },
  quest: {
    title: 'Nenhuma quest ainda',
    master: 'Acompanhe as missões do grupo: ativas no topo, depois concluídas e falhas.',
    player: 'As quests do grupo aparecem aqui.',
  },
  journal: {
    title: 'Nenhuma sessão no diário ainda',
    master: 'Um resumo por sessão, em ordem cronológica, para ninguém chegar perdido.',
    player: 'Os resumos das sessões aparecem aqui.',
  },
};

function TypeIcon({ type }: { type: WorldEntryType }) {
  const Glyph = WORLD_TYPE_ICONS[type];
  return <Glyph size={22} weight="duotone" aria-hidden="true" />;
}

function EntryMeta({ entry }: { entry: WorldEntrySummary }) {
  if (entry.type === 'quest' && entry.questStatus) {
    return (
      <Badge variant={entry.questStatus === 'active' ? 'accent' : 'outline'}>{QUEST_STATUS_LABELS[entry.questStatus]}</Badge>
    );
  }
  if (entry.type === 'journal' && entry.sessionDate) {
    return <span className="font-mono text-small text-text-secondary tabular-nums">{formatSessionDate(entry.sessionDate)}</span>;
  }
  return null;
}

function EntryRow({ entry, master, current, onOpen }: {
  entry: WorldEntrySummary;
  master: boolean;
  current: boolean;
  onOpen: (entryId: string) => void;
}) {
  return (
    <button type="button" aria-current={current ? 'true' : undefined} data-entry-id={entry.id}
      className={cn(
        'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-panel border border-border bg-card px-3 py-2 text-start text-foreground edge-raised transition-[background-color,border-color,transform] duration-(--duration-quick) ease-settle hover:border-border-strong hover:bg-muted motion-safe:active:scale-[0.99]',
        'aria-[current=true]:border-input aria-[current=true]:bg-muted',
      )}
      onClick={() => onOpen(entry.id)}>
      {entry.imageUrl ? (
        <img src={entry.imageUrl} alt="" className="size-11 shrink-0 rounded-control border border-border object-cover" />
      ) : (
        <span className="grid size-11 shrink-0 place-items-center rounded-control border border-border bg-surface-secret text-text-secondary">
          <TypeIcon type={entry.type} />
        </span>
      )}
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="font-semibold [overflow-wrap:anywhere]">{entry.title}</span>
        <span className="flex flex-wrap items-center gap-2 empty:hidden">
          <EntryMeta entry={entry} />
          <WorldVisibilityBadge visibility={entry.visibility} master={master} />
        </span>
      </span>
    </button>
  );
}

/** The entries of one type: empty state, or search and list. */
function TypePanel({ type, entries, query, onQuery, onOpen, onCreate, selectedId }: {
  type: WorldEntryType;
  entries: WorldEntrySummary[];
  query: string;
  onQuery: (query: string) => void;
  onOpen: (entryId: string) => void;
  onCreate?: (type: WorldEntryType) => void;
  selectedId?: string;
}) {
  const master = Boolean(onCreate);
  const create = onCreate && <Button onClick={() => onCreate(type)}><Plus size={18} aria-hidden="true" /> Nova entrada</Button>;
  if (entries.length === 0) {
    return (
      <EmptyState icon={WORLD_TYPE_ICONS[type]} title={EMPTY[type].title}
        description={master ? EMPTY[type].master : EMPTY[type].player} action={create} />
    );
  }
  const term = searchKey(query.trim());
  const visible = entries.filter((entry) => titleMatches(entry.title, term));
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Field className="flex-[1_1_14rem]" label="Buscar pelo título" type="search" value={query}
          onChange={(event) => onQuery(event.target.value)} />
        {create}
      </div>
      {visible.length === 0 ? (
        <p className="m-0 text-text-secondary" role="status">Nenhuma entrada com “{query.trim()}” no título.</p>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0 *:min-w-0" aria-label={WORLD_TYPE_TABS[type]}>
          {visible.map((entry) => (
            <li key={entry.id}>
              <EntryRow entry={entry} master={master} current={entry.id === selectedId} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The world of a campaign, one tab per type, with a search by title. Each
 * row opens the entry; the list does not fetch nor decide who may see what:
 * it shows what it is given, already filtered by the server.
 */
export function WorldEntryList({ entries, type, onTypeChange, onOpen, onCreate, selectedId }: {
  entries: WorldEntrySummary[];
  type: WorldEntryType;
  onTypeChange: (type: WorldEntryType) => void;
  onOpen: (entryId: string) => void;
  /** Only the master writes: without it, no "new entry" is offered. */
  onCreate?: (type: WorldEntryType) => void;
  /** The entry open beside the list, marked as current. */
  selectedId?: string;
}) {
  const [query, setQuery] = useState('');

  return (
    <Tabs value={type} onValueChange={(value) => onTypeChange(value as WorldEntryType)} className="min-w-0">
      <TabsList aria-label="Tipos de entrada" className="flex-wrap">
        {WORLD_ENTRY_TYPES.map((tab) => {
          const Glyph = WORLD_TYPE_ICONS[tab];
          return (
            <TabsTrigger key={tab} value={tab} className="min-h-11">
              <Glyph size={18} aria-hidden="true" />{WORLD_TYPE_TABS[tab]}
            </TabsTrigger>
          );
        })}
      </TabsList>

      <TabsContent value={type} className="grid gap-4">
        <TypePanel type={type} entries={entries.filter((entry) => entry.type === type)} query={query} onQuery={setQuery}
          onOpen={onOpen} onCreate={onCreate} selectedId={selectedId} />
      </TabsContent>
    </Tabs>
  );
}
