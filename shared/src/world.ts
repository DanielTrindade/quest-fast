/**
 * The campaign's world (phase 3): NPCs, places, quests and session journals
 * the master writes in markdown. Only the master writes; a player reads the
 * entries open to everyone and the ones revealed to them. The master's notes
 * never leave the server for a player.
 */
import type { Role } from './role.ts';

export const WORLD_ENTRY_TYPES = ['npc', 'location', 'quest', 'journal'] as const;
export type WorldEntryType = (typeof WORLD_ENTRY_TYPES)[number];

export const QUEST_STATUSES = ['active', 'completed', 'failed'] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

/** `some`: only the players in `viewerIds` (and the master). */
export const WORLD_VISIBILITIES = ['public', 'private', 'some'] as const;
export type WorldVisibility = (typeof WORLD_VISIBILITIES)[number];

export const WORLD_LIMITS = {
  /** Characters of a title, after trimming. */
  title: 120,
  /** Characters of the body and, apart, of the master's notes. */
  text: 20_000,
  /** Entries a campaign keeps. */
  entriesPerCampaign: 500,
  /** Players an entry may be revealed to. */
  viewers: 50,
} as const;

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

export function isWorldEntryType(value: unknown): value is WorldEntryType {
  return isOneOf(WORLD_ENTRY_TYPES, value);
}

export function isQuestStatus(value: unknown): value is QuestStatus {
  return isOneOf(QUEST_STATUSES, value);
}

export function isWorldVisibility(value: unknown): value is WorldVisibility {
  return isOneOf(WORLD_VISIBILITIES, value);
}

/** A real day of the calendar written `AAAA-MM-DD`. */
export function isSessionDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  if (month < 1 || month > 12 || day < 1) return false;
  // Counted by hand: `Date.UTC` reads the years 0 to 99 as 1900 to 1999.
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  return day <= days;
}

/** What the master's form sends to create an entry. */
export type WorldEntryInput = {
  type: WorldEntryType;
  title: string;
  /** Markdown, shown to whoever sees the entry. */
  body: string;
  /** Markdown, only ever sent to the master. */
  gmNotes: string;
  visibility: WorldVisibility;
  /** Players who see a `some` entry; ignored for the other visibilities. */
  viewerIds: string[];
  /** Quests only. */
  questStatus: QuestStatus | null;
  /** Journals only. */
  sessionDate: string | null;
  /** An asset of the campaign, uploaded through the assets route. */
  imageAssetId: string | null;
};

/** An edit: any field but the type, which is fixed once created. */
export type WorldEntryPatch = Partial<Omit<WorldEntryInput, 'type'>>;

export type WorldEntryFieldErrors = Partial<Record<keyof WorldEntryInput, string>>;

/** What is stored: line breaks unified, the title trimmed, the body without trailing blank space. */
function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, '\n').trimEnd();
}

/**
 * Checks a whole entry and returns it as stored: texts normalized, the viewer
 * list kept only for `some` and without repeats, the quest status only on a
 * quest, the session date only on a journal. The server checks that the
 * viewers are players of the campaign and that the asset is one of its own.
 */
export function parseWorldEntry(raw: unknown): { entry: WorldEntryInput } | { errors: WorldEntryFieldErrors } {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const errors: WorldEntryFieldErrors = {};

  const type = input.type;
  if (!isWorldEntryType(type)) errors.type = 'Escolha o tipo: NPC, local, quest ou diário.';

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length === 0) errors.title = 'Informe o título.';
  else if (title.length > WORLD_LIMITS.title) errors.title = `O título deve ter até ${WORLD_LIMITS.title} caracteres.`;

  const texts = { body: '', gmNotes: '' };
  for (const field of ['body', 'gmNotes'] as const) {
    const value = input[field] ?? '';
    if (typeof value !== 'string') errors[field] = 'Texto inválido.';
    else if ((texts[field] = normalizeText(value)).length > WORLD_LIMITS.text) {
      errors[field] = `O texto deve ter até ${WORLD_LIMITS.text.toLocaleString('pt-BR')} caracteres.`;
    }
  }

  const visibility = input.visibility;
  let viewerIds: string[] = [];
  if (!isWorldVisibility(visibility)) errors.visibility = 'Escolha quem vê a entrada.';
  else if (visibility === 'some') {
    const list = input.viewerIds ?? [];
    if (!Array.isArray(list) || !list.every((id) => typeof id === 'string' && id.length > 0)) {
      errors.viewerIds = 'Jogadores inválidos.';
    } else {
      viewerIds = [...new Set(list as string[])];
      if (viewerIds.length > WORLD_LIMITS.viewers) errors.viewerIds = `Revele a até ${WORLD_LIMITS.viewers} jogadores.`;
    }
  }

  const questStatus = input.questStatus ?? null;
  if (type === 'quest') {
    if (!isQuestStatus(questStatus)) errors.questStatus = 'Escolha o status da quest.';
  } else if (questStatus !== null) errors.questStatus = 'Só uma quest tem status.';

  const sessionDate = input.sessionDate ?? null;
  if (type === 'journal') {
    if (!isSessionDate(sessionDate)) errors.sessionDate = 'Informe a data da sessão.';
  } else if (sessionDate !== null) errors.sessionDate = 'Só um diário tem data da sessão.';

  const imageAssetId = input.imageAssetId ?? null;
  if (imageAssetId !== null && (typeof imageAssetId !== 'string' || imageAssetId.length === 0)) {
    errors.imageAssetId = 'Imagem inválida.';
  }

  if (Object.keys(errors).length > 0) return { errors };
  return {
    entry: {
      type: type as WorldEntryType,
      title,
      body: texts.body,
      gmNotes: texts.gmNotes,
      visibility: visibility as WorldVisibility,
      viewerIds,
      questStatus: questStatus as QuestStatus | null,
      sessionDate: sessionDate as string | null,
      imageAssetId: imageAssetId as string | null,
    },
  };
}

/**
 * An edit over the stored entry, checked as a whole. Sending a `type` is an
 * error: the type is fixed once created.
 */
export function patchWorldEntry(
  current: WorldEntryInput,
  raw: unknown,
): { entry: WorldEntryInput } | { errors: WorldEntryFieldErrors } {
  const patch = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if ('type' in patch && patch.type !== current.type) return { errors: { type: 'O tipo não muda depois de criada a entrada.' } };
  const merged: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) if (value !== undefined) merged[key] = value;
  return parseWorldEntry(merged);
}

/** Who reads the world: the master sees everything. */
export type WorldViewer = { userId: string; role: Role };

/** The visibility a stored entry has, enough to decide who reads it. */
export type WorldAudience = { visibility: WorldVisibility; viewerIds: readonly string[] };

export function canViewEntry(entry: WorldAudience, viewer: WorldViewer): boolean {
  if (viewer.role === 'master') return true;
  if (entry.visibility === 'public') return true;
  return entry.visibility === 'some' && entry.viewerIds.includes(viewer.userId);
}

/** A stored entry as the server loads it, with the image's URL resolved. */
export type WorldEntryRecord = WorldEntryInput & {
  id: string;
  imageUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

/** A line of the list: no body, no notes. */
export type WorldEntrySummary = {
  id: string;
  type: WorldEntryType;
  title: string;
  imageUrl: string | null;
  questStatus: QuestStatus | null;
  sessionDate: string | null;
  /**
   * A player only ever gets `public` or `some` ("revealed to you"), never who
   * else sees the entry.
   */
  visibility: WorldVisibility;
  createdAt: string;
  updatedAt: string;
};

export type WorldEntryView = WorldEntrySummary & {
  body: string;
  /** Only for the master: the notes and who sees a `some` entry. */
  master: { gmNotes: string; viewerIds: string[]; imageAssetId: string | null } | null;
};

export type WorldListResponse = { entries: WorldEntrySummary[] };
export type WorldEntryResponse = { entry: WorldEntryView };

function summaryOf(entry: WorldEntryRecord): WorldEntrySummary {
  return {
    id: entry.id,
    type: entry.type,
    title: entry.title,
    imageUrl: entry.imageUrl,
    questStatus: entry.questStatus,
    sessionDate: entry.sessionDate,
    visibility: entry.visibility,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

/** The line of the list the viewer may get, or null when the entry is not for them. */
export function toEntrySummary(entry: WorldEntryRecord, viewer: WorldViewer): WorldEntrySummary | null {
  return canViewEntry(entry, viewer) ? summaryOf(entry) : null;
}

/** The entry as the viewer may read it, or null when it is not for them. */
export function toEntryView(entry: WorldEntryRecord, viewer: WorldViewer): WorldEntryView | null {
  if (!canViewEntry(entry, viewer)) return null;
  const master =
    viewer.role === 'master'
      ? { gmNotes: entry.gmNotes, viewerIds: [...entry.viewerIds], imageAssetId: entry.imageAssetId }
      : null;
  return { ...summaryOf(entry), body: entry.body, master };
}

const QUEST_ORDER: Record<QuestStatus, number> = { active: 0, completed: 1, failed: 2 };
const titles = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/**
 * The order of a list of one type: journals by session date, oldest first
 * (same day: as created); quests active, then completed, then failed; then
 * everything by title.
 */
export function compareWorldEntries(a: WorldEntrySummary, b: WorldEntrySummary): number {
  if (a.type !== b.type) return WORLD_ENTRY_TYPES.indexOf(a.type) - WORLD_ENTRY_TYPES.indexOf(b.type);
  if (a.type === 'journal') {
    const byDate = (a.sessionDate ?? '').localeCompare(b.sessionDate ?? '');
    if (byDate !== 0) return byDate;
    return a.createdAt.localeCompare(b.createdAt);
  }
  if (a.type === 'quest') {
    const byStatus = QUEST_ORDER[a.questStatus ?? 'active'] - QUEST_ORDER[b.questStatus ?? 'active'];
    if (byStatus !== 0) return byStatus;
  }
  return titles.compare(a.title, b.title) || a.createdAt.localeCompare(b.createdAt);
}
