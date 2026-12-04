import type { QuestStatus, WorldEntryType, WorldVisibility } from '@quest-fast/shared';

export const WORLD_TYPE_LABELS: Record<WorldEntryType, string> = {
  npc: 'NPC',
  location: 'Local',
  quest: 'Quest',
  journal: 'Diário',
};

/** The tab of each type, in the plural. */
export const WORLD_TYPE_TABS: Record<WorldEntryType, string> = {
  npc: 'NPCs',
  location: 'Locais',
  quest: 'Quests',
  journal: 'Diário',
};

export const QUEST_STATUS_LABELS: Record<QuestStatus, string> = {
  active: 'Ativa',
  completed: 'Concluída',
  failed: 'Falhou',
};

/** How the master reads each visibility. */
export const VISIBILITY_LABELS: Record<WorldVisibility, string> = {
  public: 'Todos',
  private: 'Só o mestre',
  some: 'Alguns jogadores',
};

/** A session date (`AAAA-MM-DD`) as the table reads it, without going through a time zone. */
export function formatSessionDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—';
}

/** Accents and case do not matter when searching for "taverna". */
export function searchKey(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
}

/** Whether a title holds the search, already passed through `searchKey`. */
export function titleMatches(title: string, key: string): boolean {
  return key === '' || searchKey(title).includes(key);
}
