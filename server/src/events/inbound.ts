import type { WebSocket } from 'ws';
import type { Db } from '@quest-fast/db';
import { isArchived } from '../campaigns/archive-gate.ts';
import { clampToMap, readRulerPoints, validateAreaGeometry, type ClientSocketMessage } from '@quest-fast/shared';
import type { TokenLocks } from '../scenes/locks.ts';
import { previewAudience } from '../scenes/preview.ts';
import { movingAudience } from '../scenes/tokens.ts';
import type { EventHub, Viewer } from './hub.ts';

/** Largest message a client may send; a `token.move` is well under 100 bytes, an `area.preview` under 300, the longest `ruler.preview` under 600. */
export const INBOUND_MAX_BYTES = 1024;

/** Messages a socket may send per second; the rest of the second is dropped. */
export const INBOUND_PER_SECOND = 40;

const ID_MAX = 64;

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= ID_MAX;
}

/** A `token.move`, an `area.preview` or a `ruler.preview` as it arrived, or null for anything else. */
export function parseClientMessage(raw: string): ClientSocketMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const message = value as Record<string, unknown>;
  if (message.type === 'area.preview') {
    const { sceneId, area, done } = message;
    if (!isId(sceneId) || (done !== undefined && typeof done !== 'boolean')) return null;
    if (area === null) return { type: 'area.preview', sceneId, area: null, done: done ?? false };
    const read = validateAreaGeometry(area);
    return 'geometry' in read ? { type: 'area.preview', sceneId, area: read.geometry, done: done ?? false } : null;
  }
  if (message.type === 'ruler.preview') {
    const { sceneId, done } = message;
    if (!isId(sceneId) || (done !== undefined && typeof done !== 'boolean')) return null;
    const points = message.points === null ? null : readRulerPoints(message.points);
    if (message.points !== null && !points) return null;
    return { type: 'ruler.preview', sceneId, points, done: done ?? false };
  }
  const { type, tokenId, x, y } = message;
  if (type !== 'token.move' || !isId(tokenId)) return null;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { type, tokenId, x, y };
}

/** Counts a socket's messages in one-second windows. */
export function createRateLimit(perSecond = INBOUND_PER_SECOND, now = Date.now) {
  let windowStart = 0;
  let used = 0;
  return () => {
    const time = now();
    if (time - windowStart >= 1000) {
      windowStart = time;
      used = 0;
    }
    used += 1;
    return used <= perSecond;
  };
}

/**
 * What the server does with what a client sends, never saved: a
 * `token.move`, only from whoever holds the token's lock, relayed to whoever
 * sees the token; an `area.preview` or a `ruler.preview` on the scene open
 * for the table, relayed to whoever may see it. Anything else is ignored without an answer,
 * as is a message past the rate, and anything at all while the campaign is
 * archived: it is read-only, over the socket as over REST (#197).
 */
export function receiveFrom(
  deps: { db: Db; hub: EventHub; locks: TokenLocks },
  connection: Viewer & { campaignId: string; socket: WebSocket },
) {
  const allowed = createRateLimit();
  // Who this socket's last reference area was sent to: only they are told it was cleared.
  const preview: PreviewState = { last: null };
  // And who its last ruler was sent to: only they are told it was cleared.
  const ruler: RulerState = { last: null };
  return (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => {
    if (isBinary || !allowed()) return;
    const message = parseClientMessage(data.toString());
    if (!message || isArchived(deps.db, connection.campaignId)) return;
    if (message.type === 'area.preview') {
      relayPreview(deps, connection, message, preview);
      return;
    }
    if (message.type === 'ruler.preview') {
      relayRuler(deps, connection, message, ruler);
      return;
    }

    const lock = deps.locks.holder(message.tokenId);
    if (!lock || lock.userId !== connection.userId || lock.campaignId !== connection.campaignId) return;
    const { x, y } = clampToMap(message.x, message.y, lock.mapWidth, lock.mapHeight);
    const audience = movingAudience(deps.db, connection.campaignId, message.tokenId, { x, y });
    if (!audience) return;
    // Hidden meanwhile (on the map or in the encounter): the PATCH would be a
    // 404 for this sender, so the socket cannot move it either. The fog never
    // stops the sender: the master sees every token, a player only moves a
    // character's, which shows under the fog.
    if (!audience(connection)) {
      deps.locks.release(message.tokenId, connection.userId);
      return;
    }
    deps.locks.move(message.tokenId, connection.userId, x, y);
    deps.hub.publishTokenMoving(connection.campaignId, { tokenId: message.tokenId, x, y, ts: Date.now() }, audience, connection.socket);
  };
}

/** The last area relayed: its scene and who could see it then. */
type PreviewState = { last: { sceneId: string; canSee: (viewer: Viewer) => boolean } | null };

/**
 * Relays a reference area to whoever may see it, the sender excepted, with
 * the fog checked at the origin that goes out (kept on the map). A clear
 * goes to whoever could see the last area when it went out, on its scene:
 * asking today's fog, or another scene's, would tell a player of an area
 * they never got. One let go still stands on the table, so who saw it is
 * kept until it is cleared or replaced.
 */
function relayPreview(
  deps: { db: Db; hub: EventHub },
  connection: Viewer & { campaignId: string; socket: WebSocket },
  message: Extract<ClientSocketMessage, { type: 'area.preview' }>,
  state: PreviewState,
) {
  const { sceneId, area, done } = message;
  // A clear too: nobody hears of a scene that is no longer open.
  const audience = previewAudience(deps.db, connection, sceneId);
  if (!audience) return;
  const shown = area && { ...area, ...clampToMap(area.x, area.y, audience.map.width, audience.map.height) };
  const { last } = state;
  state.last = shown && { sceneId, canSee: audience.canSeeAt(shown) };
  const told = state.last ?? last;
  if (told?.sceneId !== sceneId) return;
  deps.hub.publishAreaPreview(
    connection.campaignId,
    { sceneId, by: { userId: connection.userId, name: audience.name }, area: shown, done, ts: Date.now() },
    told.canSee,
    connection.socket,
  );
}

/** The last path relayed: its scene and who could see it then. */
type RulerState = { last: { sceneId: string; canSee: (viewer: Viewer) => boolean } | null };

/**
 * Relays the ruler's path to whoever may see it, the sender excepted, with
 * the fog checked on every point that goes out. A clear goes to whoever could
 * see the last path when it went out, on its scene: asking today's fog, or
 * another scene's, would tell a player of a ruler they never got.
 */
function relayRuler(
  deps: { db: Db; hub: EventHub },
  connection: Viewer & { campaignId: string; socket: WebSocket },
  message: Extract<ClientSocketMessage, { type: 'ruler.preview' }>,
  state: RulerState,
) {
  const { sceneId, points, done } = message;
  // A clear too: nobody hears of a scene that is no longer open.
  const audience = previewAudience(deps.db, connection, sceneId);
  if (!audience) return;
  const shown = points?.map(({ x, y }) => clampToMap(x, y, audience.map.width, audience.map.height)) ?? null;
  const { last } = state;
  state.last = shown && { sceneId, canSee: audience.canSeeRuler(shown) };
  const told = state.last ?? last;
  if (told?.sceneId !== sceneId) return;
  deps.hub.publishRulerPreview(
    connection.campaignId,
    { sceneId, by: { userId: connection.userId, name: audience.name }, points: shown, done, ts: Date.now() },
    told.canSee,
    connection.socket,
  );
}
