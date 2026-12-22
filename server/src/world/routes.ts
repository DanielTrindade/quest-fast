import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { assets, campaignMembers, sessionEvents, users, worldEntries, worldEntryViewers, type Db, type WorldEntryRow } from '@quest-fast/db';
import {
  SESSION_SUMMARY_LIMITS,
  WORLD_LIMITS,
  buildSessionSummary,
  compareWorldEntries,
  parseSummaryDraftInput,
  parseWorldEntry,
  patchWorldEntry,
  toEntrySummary,
  toEntryView,
  type SessionEvent,
  type SummaryDraftResponse,
  type WorldEntryFieldErrors,
  type WorldEntryInput,
  type WorldEntryRecord,
  type WorldEntrySummary,
  type WorldViewer,
} from '@quest-fast/shared';
import type { AssetStore } from '../assets/store.ts';
import type { Context } from '../context.ts';
import { redactEvent } from '../events/redact.ts';
import { requireAuth, requireCampaignRole } from '../middleware.ts';

const NOT_FOUND = 'Entrada não encontrada.';

type Row = WorldEntryRow & { imagePath: string | null };

function loadRows(db: Db, campaignId: string, entryId?: string): Row[] {
  const where = entryId
    ? and(eq(worldEntries.campaignId, campaignId), eq(worldEntries.id, entryId))
    : eq(worldEntries.campaignId, campaignId);
  return db
    .select({ entry: worldEntries, imagePath: assets.path })
    .from(worldEntries)
    .leftJoin(assets, eq(assets.id, worldEntries.imageAssetId))
    .where(where)
    .all()
    .map(({ entry, imagePath }) => ({ ...entry, imagePath }));
}

/** The players each entry is revealed to, for the entries given. */
function viewersOf(db: Db, entryIds: string[]): Map<string, string[]> {
  const viewers = new Map<string, string[]>();
  if (entryIds.length === 0) return viewers;
  const rows = db
    .select({ entryId: worldEntryViewers.entryId, userId: worldEntryViewers.userId })
    .from(worldEntryViewers)
    .where(inArray(worldEntryViewers.entryId, entryIds))
    .all();
  for (const { entryId, userId } of rows) viewers.set(entryId, [...(viewers.get(entryId) ?? []), userId]);
  return viewers;
}

function toRecord(store: AssetStore, row: Row, viewerIds: string[]): WorldEntryRecord {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    gmNotes: row.gmNotes,
    visibility: row.visibility,
    viewerIds,
    questStatus: row.questStatus,
    sessionDate: row.sessionDate,
    imageAssetId: row.imageAssetId,
    imageUrl: row.imagePath ? store.urlFor(row.imagePath) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function loadRecord(db: Db, store: AssetStore, campaignId: string, entryId: string): WorldEntryRecord | null {
  const [row] = loadRows(db, campaignId, entryId);
  if (!row) return null;
  return toRecord(store, row, viewersOf(db, [row.id]).get(row.id) ?? []);
}

function visibleSummaryEvents(db: Db, campaignId: string, period: { from: string; to: string }): { events: SessionEvent[]; totalEvents: number } {
  const where = and(
    eq(sessionEvents.campaignId, campaignId),
    gte(sessionEvents.createdAt, new Date(period.from)),
    lte(sessionEvents.createdAt, new Date(period.to)),
    eq(sessionEvents.secret, false),
  );
  const batchSize = SESSION_SUMMARY_LIMITS.maxEvents + 1;
  const events: SessionEvent[] = [];
  let offset = 0;
  let truncatedRead = false;
  // Hidden events are dropped after reading, so a full batch may need another page.
  while (!truncatedRead) {
    const rows = db
      .select({ event: sessionEvents, userName: users.name })
      .from(sessionEvents)
      .innerJoin(users, eq(users.id, sessionEvents.userId))
      .where(where)
      .orderBy(asc(sessionEvents.createdAt), asc(sql`${sessionEvents}.rowid`))
      .limit(batchSize)
      .offset(offset)
      .all();
    if (rows.length === 0) break;
    offset += rows.length;
    for (const { event, userName } of rows) {
      const stored = {
        id: event.id,
        campaignId: event.campaignId,
        userId: event.userId,
        userName,
        type: event.type,
        secret: event.secret,
        payload: event.payload,
        createdAt: event.createdAt.toISOString(),
      } as SessionEvent;
      const redacted = redactEvent(stored, 'player');
      if (!redacted) continue;
      events.push(redacted);
      if (events.length > SESSION_SUMMARY_LIMITS.maxEvents) {
        truncatedRead = true;
        break;
      }
    }
    if (truncatedRead || rows.length < batchSize) break;
  }
  if (!truncatedRead) return { events, totalEvents: events.length };
  // Same rule as `redactEvent`: an area attack that only reached hidden targets tells nothing to the table.
  const total = db
    .select({ total: count() })
    .from(sessionEvents)
    .where(and(where, sql`not (
      ${sessionEvents.type} = 'roll'
      and coalesce(json_extract(${sessionEvents.payload}, '$.rollKind'), '') = 'attack'
      and coalesce(json_type(${sessionEvents.payload}, '$.targets'), '') = 'array'
      and not exists (
        select 1 from json_each(${sessionEvents.payload}, '$.targets') as target
        where coalesce(json_extract(target.value, '$.hidden'), 0) = 0
      )
    )`))
    .get()!.total;
  return { events, totalEvents: Math.max(total, events.length) };
}

/**
 * What the database cannot check alone: the viewers are players of this
 * campaign (never the master) and the image is an asset of this campaign.
 */
function campaignErrors(db: Db, campaignId: string, entry: WorldEntryInput): WorldEntryFieldErrors {
  const errors: WorldEntryFieldErrors = {};
  if (entry.viewerIds.length > 0) {
    const players = db
      .select({ userId: campaignMembers.userId })
      .from(campaignMembers)
      .where(
        and(
          eq(campaignMembers.campaignId, campaignId),
          eq(campaignMembers.role, 'player'),
          inArray(campaignMembers.userId, entry.viewerIds),
        ),
      )
      .all();
    if (players.length !== entry.viewerIds.length) errors.viewerIds = 'Escolha jogadores desta campanha.';
  }
  if (entry.imageAssetId !== null) {
    const asset = db.select({ campaignId: assets.campaignId }).from(assets).where(eq(assets.id, entry.imageAssetId)).get();
    if (asset?.campaignId !== campaignId) errors.imageAssetId = 'Imagem inválida.';
  }
  return errors;
}

/** The first message names the problem for the API; `fields` lets the form place each one. */
function invalid<E extends object>(errors: E) {
  const first = Object.values(errors).find((message): message is string => typeof message === 'string');
  return { error: first ?? 'Entrada inválida.', fields: errors };
}

function columns(entry: WorldEntryInput) {
  return {
    title: entry.title,
    body: entry.body,
    gmNotes: entry.gmNotes,
    visibility: entry.visibility,
    questStatus: entry.questStatus,
    sessionDate: entry.sessionDate,
    imageAssetId: entry.imageAssetId,
  };
}

function replaceViewers(tx: Pick<Db, 'insert' | 'delete'>, entryId: string, viewerIds: string[]) {
  tx.delete(worldEntryViewers).where(eq(worldEntryViewers.entryId, entryId)).run();
  if (viewerIds.length > 0) {
    tx.insert(worldEntryViewers).values(viewerIds.map((userId) => ({ entryId, userId }))).run();
  }
}

/**
 * A player leaving or removed from the campaign stops being a viewer of its
 * entries: coming back does not bring back what had been revealed.
 */
export function forgetWorldViewer(db: Db, campaignId: string, userId: string) {
  const entryIds = db.select({ id: worldEntries.id }).from(worldEntries).where(eq(worldEntries.campaignId, campaignId));
  db.delete(worldEntryViewers)
    .where(and(eq(worldEntryViewers.userId, userId), inArray(worldEntryViewers.entryId, entryIds)))
    .run();
}

/**
 * The world of a campaign. Every member reads what is for them; only the
 * master writes (a player gets 403). An entry a player may not read answers
 * 404, as if it did not exist; a non-member gets 404 for everything.
 */
export function worldRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth, requireCampaignRole());

  const viewerOf = (c: { var: Context['Variables'] }): WorldViewer => ({ userId: c.var.user.id, role: c.var.role });

  routes.get('/', (c) => {
    const { db, assets: store } = c.var.deps;
    const rows = loadRows(db, c.var.campaignId);
    const viewers = viewersOf(db, rows.map((row) => row.id));
    const viewer = viewerOf(c);
    const entries = rows
      .map((row) => toEntrySummary(toRecord(store, row, viewers.get(row.id) ?? []), viewer))
      .filter((entry): entry is WorldEntrySummary => entry !== null)
      .sort(compareWorldEntries);
    return c.json({ entries });
  });

  routes.post('/summary-draft', requireCampaignRole('master'), async (c) => {
    const { db, assets: store, hub } = c.var.deps;
    const { campaignId } = c.var;
    const parsed = parseSummaryDraftInput(await c.req.json().catch(() => null));
    if ('errors' in parsed) return c.json(invalid(parsed.errors), 422);
    const input = parsed.input;

    const { events: visible, totalEvents } = visibleSummaryEvents(db, campaignId, input);
    const summary = buildSessionSummary({ events: visible, totalEvents, ...input });
    const id = randomUUID();
    const created = db.transaction((tx) => {
      const total = tx.select({ total: count() }).from(worldEntries).where(eq(worldEntries.campaignId, campaignId)).get()!.total;
      if (total >= WORLD_LIMITS.entriesPerCampaign) return false;
      const at = new Date();
      tx.insert(worldEntries)
        .values({
          id,
          campaignId,
          type: 'journal',
          title: summary.title,
          body: summary.body,
          gmNotes: '',
          visibility: 'private',
          questStatus: null,
          sessionDate: summary.sessionDate,
          imageAssetId: null,
          createdAt: at,
          updatedAt: at,
        })
        .run();
      return true;
    });
    if (!created) {
      return c.json({ error: `A campanha chegou ao limite de ${WORLD_LIMITS.entriesPerCampaign} entradas.` }, 409);
    }
    hub.publishWorldChanged(campaignId);
    const response: SummaryDraftResponse = {
      entry: toEntryView(loadRecord(db, store, campaignId, id)!, viewerOf(c))!,
      draft: {
        ...input,
        sessionDate: summary.sessionDate,
        totalEvents: summary.totalEvents,
        includedEvents: summary.includedEvents,
        truncated: summary.truncated,
        droppedByLimit: summary.droppedByLimit,
        droppedByText: summary.droppedByText,
      },
    };
    return c.json(response, 201);
  });

  routes.get('/:entryId', (c) => {
    const { db, assets: store } = c.var.deps;
    const record = loadRecord(db, store, c.var.campaignId, c.req.param('entryId'));
    const entry = record && toEntryView(record, viewerOf(c));
    if (!entry) return c.json({ error: NOT_FOUND }, 404);
    return c.json({ entry });
  });

  routes.post('/', requireCampaignRole('master'), async (c) => {
    const { db, assets: store, hub } = c.var.deps;
    const { campaignId } = c.var;
    const parsed = parseWorldEntry(await c.req.json().catch(() => null));
    if ('errors' in parsed) return c.json(invalid(parsed.errors), 422);
    const { entry } = parsed;
    const errors = campaignErrors(db, campaignId, entry);
    if (Object.keys(errors).length > 0) return c.json(invalid(errors), 422);

    const id = randomUUID();
    const created = db.transaction((tx) => {
      const total = tx.select({ total: count() }).from(worldEntries).where(eq(worldEntries.campaignId, campaignId)).get()!.total;
      if (total >= WORLD_LIMITS.entriesPerCampaign) return false;
      const at = new Date();
      tx.insert(worldEntries).values({ id, campaignId, type: entry.type, ...columns(entry), createdAt: at, updatedAt: at }).run();
      replaceViewers(tx, id, entry.viewerIds);
      return true;
    });
    if (!created) {
      return c.json({ error: `A campanha chegou ao limite de ${WORLD_LIMITS.entriesPerCampaign} entradas.` }, 409);
    }
    hub.publishWorldChanged(campaignId);
    return c.json({ entry: toEntryView(loadRecord(db, store, campaignId, id)!, viewerOf(c)) }, 201);
  });

  routes.patch('/:entryId', requireCampaignRole('master'), async (c) => {
    const { db, assets: store, hub } = c.var.deps;
    const { campaignId } = c.var;
    const current = loadRecord(db, store, campaignId, c.req.param('entryId'));
    if (!current) return c.json({ error: NOT_FOUND }, 404);
    const parsed = patchWorldEntry(current, await c.req.json().catch(() => null));
    if ('errors' in parsed) return c.json(invalid(parsed.errors), 422);
    const { entry } = parsed;
    const errors = campaignErrors(db, campaignId, entry);
    if (Object.keys(errors).length > 0) return c.json(invalid(errors), 422);

    db.transaction((tx) => {
      tx.update(worldEntries).set({ ...columns(entry), updatedAt: new Date() }).where(eq(worldEntries.id, current.id)).run();
      replaceViewers(tx, current.id, entry.viewerIds);
    });
    hub.publishWorldChanged(campaignId);
    return c.json({ entry: toEntryView(loadRecord(db, store, campaignId, current.id)!, viewerOf(c)) });
  });

  routes.delete('/:entryId', requireCampaignRole('master'), (c) => {
    const { db, hub } = c.var.deps;
    const { campaignId } = c.var;
    const deleted = db
      .delete(worldEntries)
      .where(and(eq(worldEntries.id, c.req.param('entryId')), eq(worldEntries.campaignId, campaignId)))
      .run();
    if (deleted.changes === 0) return c.json({ error: NOT_FOUND }, 404);
    hub.publishWorldChanged(campaignId);
    return c.body(null, 204);
  });

  return routes;
}
