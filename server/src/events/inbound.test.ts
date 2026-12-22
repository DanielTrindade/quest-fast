import test from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import { campaigns } from '@quest-fast/db';
import { RULER_LIMITS } from '@quest-fast/shared';
import { createTestDb } from '../testing.ts';
import type { TokenLocks } from '../scenes/locks.ts';
import type { EventHub } from './hub.ts';
import { INBOUND_MAX_BYTES, INBOUND_PER_SECOND, createRateLimit, parseClientMessage, receiveFrom } from './inbound.ts';

test('only a well-formed token.move is read', () => {
  assert.deepEqual(parseClientMessage('{"type":"token.move","tokenId":"t1","x":10.5,"y":20}'), {
    type: 'token.move',
    tokenId: 't1',
    x: 10.5,
    y: 20,
  });
  for (const raw of [
    'not json',
    'null',
    '[]',
    '{"type":"token.drop","tokenId":"t1","x":1,"y":1}',
    '{"type":"token.move","tokenId":"","x":1,"y":1}',
    `{"type":"token.move","tokenId":"${'t'.repeat(65)}","x":1,"y":1}`,
    '{"type":"token.move","tokenId":"t1","x":"1","y":1}',
    '{"type":"token.move","tokenId":"t1","x":1}',
    '{"type":"token.move","tokenId":"t1","x":1e400,"y":1}',
  ]) {
    assert.equal(parseClientMessage(raw), null, raw);
  }
});

test('a socket sends at most 40 messages a second; the rest is dropped', () => {
  let time = 5000;
  const allowed = createRateLimit(INBOUND_PER_SECOND, () => time);
  const first = Array.from({ length: 45 }, () => allowed());
  assert.equal(first.filter(Boolean).length, 40);
  assert.deepEqual(first.slice(38, 42), [true, true, false, false]);
  time += 999;
  assert.equal(allowed(), false);
  time += 1;
  assert.equal(allowed(), true);
});

test('an area.preview is read with its geometry normalised, or a null area to clear it', () => {
  assert.deepEqual(
    parseClientMessage('{"type":"area.preview","sceneId":"s1","area":{"shape":"cube","size":3,"x":1,"y":2,"angle":95},"done":true}'),
    { type: 'area.preview', sceneId: 's1', area: { shape: 'cube', size: 3, width: 1.5, x: 1, y: 2, angle: 90 }, done: true },
  );
  assert.deepEqual(parseClientMessage('{"type":"area.preview","sceneId":"s1","area":null}'), {
    type: 'area.preview',
    sceneId: 's1',
    area: null,
    done: false,
  });
  for (const raw of [
    '{"type":"area.preview","area":null}',
    '{"type":"area.preview","sceneId":"","area":null}',
    '{"type":"area.preview","sceneId":"s1","area":null,"done":1}',
    '{"type":"area.preview","sceneId":"s1","area":{"shape":"star","size":3,"x":1,"y":2}}',
    '{"type":"area.preview","sceneId":"s1","area":{"shape":"sphere","size":2,"x":1,"y":2}}',
    '{"type":"area.preview","sceneId":"s1"}',
  ]) {
    assert.equal(parseClientMessage(raw), null, raw);
  }
});

test('a ruler.preview is read with its points, or null points to clear it', () => {
  assert.deepEqual(parseClientMessage('{"type":"ruler.preview","sceneId":"s1","points":[{"x":1,"y":2},{"x":3,"y":4}],"done":true}'), {
    type: 'ruler.preview', sceneId: 's1', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], done: true,
  });
  assert.deepEqual(parseClientMessage('{"type":"ruler.preview","sceneId":"s1","points":null}'), {
    type: 'ruler.preview', sceneId: 's1', points: null, done: false,
  });
  for (const raw of [
    '{"type":"ruler.preview","points":null}',
    '{"type":"ruler.preview","sceneId":"","points":null}',
    '{"type":"ruler.preview","sceneId":"s1"}',
    '{"type":"ruler.preview","sceneId":"s1","points":[]}',
    '{"type":"ruler.preview","sceneId":"s1","points":[{"x":1}]}',
    '{"type":"ruler.preview","sceneId":"s1","points":[{"x":1e400,"y":1}]}',
    '{"type":"ruler.preview","sceneId":"s1","points":[{"x":0.0000012345678901234567,"y":1}]}',
    '{"type":"ruler.preview","sceneId":"s1","points":null,"done":1}',
  ]) {
    assert.equal(parseClientMessage(raw), null, raw);
  }
});

test('the longest path that is accepted fits the message limit', () => {
  const points = Array.from({ length: RULER_LIMITS.maxPoints }, () => ({ x: -RULER_LIMITS.maxCoordinate, y: -RULER_LIMITS.maxCoordinate }));
  const raw = JSON.stringify({ type: 'ruler.preview', sceneId: '00000000-0000-4000-8000-000000000000', points, done: false });
  assert.ok(parseClientMessage(raw), 'it is accepted');
  assert.ok(Buffer.byteLength(raw) <= INBOUND_MAX_BYTES, `${Buffer.byteLength(raw)} bytes`);
});

test('an archived campaign takes nothing from a socket: no drag, no reference area, no ruler', () => {
  const db = createTestDb();
  db.insert(campaigns).values({ id: 'c1', name: 'Mesa', inviteCode: 'ABC234', archivedAt: new Date() }).run();
  const touched: string[] = [];
  // Any use of the hub or the locks is a message that got through.
  const spy = <T extends object>(name: string) =>
    new Proxy({}, { get: (_, key) => () => touched.push(`${name}.${String(key)}`) }) as T;
  const receive = receiveFrom(
    { db, hub: spy<EventHub>('hub'), locks: spy<TokenLocks>('locks') },
    { campaignId: 'c1', role: 'master', userId: 'u1', socket: {} as WebSocket },
  );
  receive(Buffer.from(JSON.stringify({ type: 'token.move', tokenId: 't1', x: 10, y: 10 })), false);
  receive(Buffer.from(JSON.stringify({ type: 'area.preview', sceneId: 's1', area: null, done: false })), false);
  receive(Buffer.from(JSON.stringify({ type: 'area.preview', sceneId: 's1', area: { shape: 'sphere', size: 6, width: 1.5, x: 1, y: 1, angle: 0 }, done: false })), false);
  receive(Buffer.from(JSON.stringify({ type: 'ruler.preview', sceneId: 's1', points: [{ x: 1, y: 1 }], done: false })), false);
  assert.deepEqual(touched, []);
});
