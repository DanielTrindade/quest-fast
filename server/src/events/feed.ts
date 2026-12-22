import { randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { sessionEvents, users, type Db } from '@quest-fast/db';
import type { CampaignArchivePayload, CampaignArchiveSessionEvent, CombatPayload, CombatSessionEvent, RewardDistributedPayload, RewardDistributedSessionEvent, RollPayload, RollSessionEvent, SessionEvent, SpellCastPayload, SpellCastSessionEvent } from '@quest-fast/shared';
import { redactEvent } from './redact.ts';

/**
 * Persisting a roll event. `userName` is baked in so the feed stays readable
 * even if a member is later removed from the campaign.
 */
export function recordRollEvent(
  db: Pick<Db, 'insert'>,
  input: {
    campaignId: string;
    userId: string;
    userName: string;
    secret: boolean;
    payload: RollPayload;
  },
): RollSessionEvent {
  const row = db
    .insert(sessionEvents)
    .values({
      id: randomUUID(),
      campaignId: input.campaignId,
      userId: input.userId,
      type: 'roll',
      secret: input.secret,
      payload: input.payload,
    })
    .returning()
    .get();

  return {
    id: row.id,
    campaignId: row.campaignId,
    userId: row.userId,
    userName: input.userName,
    type: row.type as RollSessionEvent['type'],
    secret: row.secret,
    payload: row.payload as RollPayload,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * What happens in a fight. The payload is stored whole and redacted on read;
 * a secret event never reaches a player at all.
 */
export function recordCombatEvent(
  db: Pick<Db, 'insert'>,
  input: {
    campaignId: string;
    userId: string;
    userName: string;
    payload: CombatPayload;
    secret?: boolean;
  },
): CombatSessionEvent {
  const row = db
    .insert(sessionEvents)
    .values({
      id: randomUUID(),
      campaignId: input.campaignId,
      userId: input.userId,
      type: input.payload.kind,
      secret: input.secret ?? false,
      payload: input.payload,
    })
    .returning()
    .get();

  // The type is the payload's kind, so the pair is consistent by construction.
  return {
    id: row.id,
    campaignId: row.campaignId,
    userId: row.userId,
    userName: input.userName,
    secret: row.secret,
    createdAt: row.createdAt.toISOString(),
    type: input.payload.kind,
    payload: input.payload,
  } as CombatSessionEvent;
}

/** A spell cast from the sheet, read by the whole table. */
export function recordSpellCastEvent(
  db: Pick<Db, 'insert'>,
  input: { campaignId: string; userId: string; userName: string; payload: SpellCastPayload },
): SpellCastSessionEvent {
  const row = db
    .insert(sessionEvents)
    .values({ id: randomUUID(), campaignId: input.campaignId, userId: input.userId, type: 'spell.cast', secret: false, payload: input.payload })
    .returning()
    .get();
  return {
    id: row.id,
    campaignId: row.campaignId,
    userId: row.userId,
    userName: input.userName,
    secret: row.secret,
    createdAt: row.createdAt.toISOString(),
    type: 'spell.cast',
    payload: input.payload,
  };
}

/** The master archived or reopened the campaign, read by the whole table. */
export function recordCampaignArchiveEvent(
  db: Pick<Db, 'insert'>,
  input: { campaignId: string; userId: string; userName: string; payload: CampaignArchivePayload },
): CampaignArchiveSessionEvent {
  const row = db
    .insert(sessionEvents)
    .values({ id: randomUUID(), campaignId: input.campaignId, userId: input.userId, type: input.payload.kind, secret: false, payload: input.payload })
    .returning()
    .get();
  return {
    id: row.id,
    campaignId: row.campaignId,
    userId: row.userId,
    userName: input.userName,
    secret: row.secret,
    createdAt: row.createdAt.toISOString(),
    type: input.payload.kind,
    payload: input.payload,
  };
}

/** The master distributed XP or a milestone, coins and items; the whole table reads it. */
export function recordRewardEvent(
  db: Pick<Db, 'insert'>,
  input: { campaignId: string; userId: string; userName: string; payload: RewardDistributedPayload },
): RewardDistributedSessionEvent {
  const row = db
    .insert(sessionEvents)
    .values({ id: randomUUID(), campaignId: input.campaignId, userId: input.userId, type: 'reward.distributed', secret: false, payload: input.payload })
    .returning()
    .get();
  return {
    id: row.id,
    campaignId: row.campaignId,
    userId: row.userId,
    userName: input.userName,
    secret: row.secret,
    createdAt: row.createdAt.toISOString(),
    type: 'reward.distributed',
    payload: input.payload,
  };
}

export type FeedPage = { events: SessionEvent[]; nextCursor: string | null };

/**
 * Latest events, oldest first, ready for the client. `before` is an opaque
 * cursor (an event id): the page starts right before that event. Secret
 * events are filtered in SQL so the limit counts only what the reader may
 * see, keeping `nextCursor` honest for players.
 */
export function readFeed(
  db: Db,
  campaignId: string,
  role: 'master' | 'player',
  options: { limit?: number; before?: string } = {},
): FeedPage {
  const limit = options.limit ?? 50;
  const conditions = [eq(sessionEvents.campaignId, campaignId)];
  if (role !== 'master') conditions.push(eq(sessionEvents.secret, false));

  if (options.before) {
    const cursor = db
      .select({
        // The raw column value, so the SQL template binds a number, not a Date.
        createdAt: sql<number>`${sessionEvents.createdAt}`,
        rowid: sql<number>`${sessionEvents}.rowid`,
      })
      .from(sessionEvents)
      .where(and(eq(sessionEvents.id, options.before), eq(sessionEvents.campaignId, campaignId)))
      .get();
    if (!cursor) return { events: [], nextCursor: null };
    // Timestamps share a second at the table; `rowid` keeps insertion order
    // stable within it, so "before" is well-defined even on ties.
    conditions.push(
      sql`(${sessionEvents.createdAt} < ${cursor.createdAt} OR (${sessionEvents.createdAt} = ${cursor.createdAt} AND ${sessionEvents}.rowid < ${cursor.rowid}))`,
    );
  }

  const rows = db
    .select({ event: sessionEvents, userName: users.name })
    .from(sessionEvents)
    .innerJoin(users, eq(users.id, sessionEvents.userId))
    .where(and(...conditions))
    .orderBy(desc(sessionEvents.createdAt), sql`${sessionEvents}.rowid desc`)
    // One extra row tells whether anything older exists, so a history that
    // ends exactly on a page boundary does not offer an empty "load more".
    .limit(limit + 1)
    .all();
  const hasOlder = rows.length > limit;
  const page = rows.slice(0, limit).reverse();

  const events = page.flatMap(({ event, userName }) => {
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
    // Secret rows were already filtered in SQL; redaction only trims payloads.
    const visible = redactEvent(stored, role);
    return visible ? [visible] : [];
  });

  // The oldest row read is the cursor for the next "load more", even when
  // redaction left it out of this reader's page.
  const nextCursor = hasOlder ? page[0]!.event.id : null;
  return { events, nextCursor };
}