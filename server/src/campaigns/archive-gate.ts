import { eq } from 'drizzle-orm';
import { campaigns } from '@quest-fast/db';
import type { Executor } from '../combat/state.ts';

/** Whether the campaign is archived (read-only); a campaign that is gone counts as archived. */
export function isArchived(db: Executor, campaignId: string): boolean {
  const campaign = db.select({ archivedAt: campaigns.archivedAt }).from(campaigns).where(eq(campaigns.id, campaignId)).get();
  return !campaign || campaign.archivedAt !== null;
}

/** How long archiving waits for the writes already under way before giving up. */
export const ARCHIVE_WAIT_MS = 5000;

type Gate = { inFlight: Map<string, number>; closing: Set<string>; waiters: Map<string, (() => void)[]> };

// One gate per database, which is one per app (a single process): tests that
// build several apps never share their counts.
const gates = new WeakMap<object, Gate>();

function gateOf(db: object): Gate {
  let gate = gates.get(db);
  if (!gate) {
    gate = { inFlight: new Map(), closing: new Set(), waiters: new Map() };
    gates.set(db, gate);
  }
  return gate;
}

/**
 * The middleware checks `archived_at` before a write's handler runs, but the
 * handler may still await its body or an upload and only then write. So every
 * write in a campaign is counted from the check to its answer, and archiving
 * waits for the count to reach zero, refusing new writes meanwhile (#197).
 * Returns the function that ends the write, or null while the campaign is
 * being archived.
 */
export function startWrite(db: object, campaignId: string): (() => void) | null {
  const gate = gateOf(db);
  if (gate.closing.has(campaignId)) return null;
  gate.inFlight.set(campaignId, (gate.inFlight.get(campaignId) ?? 0) + 1);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    const left = (gate.inFlight.get(campaignId) ?? 1) - 1;
    if (left > 0) {
      gate.inFlight.set(campaignId, left);
      return;
    }
    gate.inFlight.delete(campaignId);
    for (const wake of gate.waiters.get(campaignId) ?? []) wake();
    gate.waiters.delete(campaignId);
  };
}

/**
 * Refuses new writes in the campaign and waits for the ones under way, at most
 * `waitMs`. True when none is left: the caller archives and then calls
 * `openWrites`. False on timeout, with writes open again.
 */
export async function closeWrites(db: object, campaignId: string, waitMs = ARCHIVE_WAIT_MS): Promise<boolean> {
  const gate = gateOf(db);
  gate.closing.add(campaignId);
  if (!gate.inFlight.has(campaignId)) return true;
  const idle = await new Promise<boolean>((resolve) => {
    // Not unref'd: the archive request is waiting on it, and it lasts at most `waitMs`.
    const timer = setTimeout(() => resolve(false), waitMs);
    const waiters = gate.waiters.get(campaignId) ?? [];
    waiters.push(() => {
      clearTimeout(timer);
      resolve(true);
    });
    gate.waiters.set(campaignId, waiters);
  });
  if (!idle) gate.closing.delete(campaignId);
  return idle;
}

/** Lets writes in again; once archived, the middleware refuses them by itself. */
export function openWrites(db: object, campaignId: string) {
  gateOf(db).closing.delete(campaignId);
}
