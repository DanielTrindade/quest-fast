import test from 'node:test';
import assert from 'node:assert/strict';
import { AREA_LIMITS, RULER_LIMITS, readRulerPoints } from '@quest-fast/shared';
import { describeRuler, extendRuler, rulerPoint, samePath } from '../src/lib/ruler-tool.ts';
import { createRulerPreviewStore } from '../src/lib/ruler-preview.ts';

const grid = { enabled: true, cellSize: 50, offsetX: 10, offsetY: 0, snap: false, opacity: 1 };
const map = { width: 600, height: 420 };

test('a point rests on the centre of its square, whether or not tokens snap', () => {
  assert.deepEqual(rulerPoint({ x: 61, y: 3 }, grid, map), { x: 85, y: 25 });
  assert.deepEqual(rulerPoint({ x: 61, y: 3 }, { ...grid, enabled: false }, map), { x: 61, y: 3 });
  assert.deepEqual(rulerPoint({ x: 900, y: -50 }, { ...grid, enabled: false }, map), { x: 600, y: 0 });
});

test('a point is in whole pixels, as the socket takes it, and stays in its square', () => {
  const uneven = { ...grid, cellSize: 62.5, offsetX: 0 };
  const point = rulerPoint({ x: 70, y: 70 }, uneven, map);
  assert.deepEqual(point, { x: 94, y: 94 });
  assert.ok(readRulerPoints([point, rulerPoint({ x: 10.4, y: 20.6 }, { ...grid, enabled: false }, map)]));
});

test('in a square the edge cuts, the point stays on the map', () => {
  assert.deepEqual(rulerPoint({ x: 5, y: 410 }, grid, map), { x: 0, y: 420 });
});

test('a path grows by a corner, but not in place nor past its limit', () => {
  const start = [{ x: 0, y: 0 }];
  assert.deepEqual(extendRuler(start, { x: 1, y: 0 }), [{ x: 0, y: 0 }, { x: 1, y: 0 }]);
  assert.equal(extendRuler(start, { x: 0, y: 0 }), start);
  const full = Array.from({ length: RULER_LIMITS.maxPoints }, (_, index) => ({ x: index, y: 0 }));
  assert.equal(extendRuler(full, { x: 99, y: 0 }), full);
  assert.equal(samePath(start, [{ x: 0, y: 0 }]), true);
  assert.equal(samePath(start, [{ x: 0, y: 1 }]), false);
});

test('the measure reads as the table says it', () => {
  assert.equal(describeRuler([{ x: 35, y: 25 }, { x: 85, y: 75 }], grid), '1 casa, 1,5 m');
  assert.equal(describeRuler([{ x: 35, y: 25 }, { x: 185, y: 175 }, { x: 185, y: 25 }], grid), '6 casas, 9 m');
});

test('someone else\'s ruler lingers once let go, and a clear takes it away', () => {
  const store = createRulerPreviewStore();
  const message = { type: 'ruler.previewing' as const, sceneId: 's1', by: { userId: 'u1', name: 'Bia' }, points: [{ x: 1, y: 1 }], done: true, ts: 0 };
  store.push(message, 0);
  assert.deepEqual(store.shown('s1', AREA_LIMITS.previewLingerMs), [{ userId: 'u1', name: 'Bia', sceneId: 's1', points: [{ x: 1, y: 1 }], done: true }]);
  assert.equal(store.shown('s1', AREA_LIMITS.previewLingerMs + 1).length, 0);
  store.push(message, 0);
  store.push({ ...message, points: null, done: false }, 1);
  assert.equal(store.shown('s1', 1).length, 0);
});
