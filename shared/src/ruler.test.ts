import test from 'node:test';
import assert from 'node:assert/strict';
import { RULER_LIMITS, isRulerVisible, measureRuler, readRulerPoints } from './ruler.ts';
import { applyFog } from './fog.ts';

const grid = { cellSize: 50, offsetX: 0, offsetY: 0 };
/** The centre of a square, counted from 0. */
const at = (column: number, row: number) => ({ x: column * 50 + 25, y: row * 50 + 25 });

test('a diagonal square costs the same 1.5 m as a straight one', () => {
  assert.deepEqual(measureRuler([at(0, 0), at(3, 3)], grid), { squares: 3, meters: 4.5 });
  assert.deepEqual(measureRuler([at(0, 0), at(3, 1)], grid), { squares: 3, meters: 4.5 });
});

test('a path adds up its stretches, going around instead of straight across', () => {
  const around = [at(0, 0), at(0, 4), at(4, 4)];
  assert.deepEqual(measureRuler(around, grid), { squares: 8, meters: 12 });
  assert.deepEqual(measureRuler([around[0]!, around[2]!], grid), { squares: 4, meters: 6 });
  assert.equal(measureRuler([at(0, 0), at(2, 0), at(0, 0)], grid).squares, 4, 'coming back counts again');
});

test('one point, or a stretch inside one square, measures nothing', () => {
  assert.deepEqual(measureRuler([], grid), { squares: 0, meters: 0 });
  assert.deepEqual(measureRuler([at(2, 2)], grid), { squares: 0, meters: 0 });
  assert.equal(measureRuler([{ x: 1, y: 1 }, { x: 49, y: 49 }], grid).squares, 0);
});

test('the squares are the grid\'s, offset included', () => {
  const points = [{ x: 45, y: 25 }, { x: 55, y: 25 }];
  assert.equal(measureRuler(points, grid).squares, 1);
  assert.equal(measureRuler(points, { ...grid, offsetX: 10 }).squares, 0);
});

test('a path is read with only its coordinates, and refused when malformed', () => {
  assert.deepEqual(readRulerPoints([{ x: -1, y: 2, name: 'x' }]), [{ x: -1, y: 2 }]);
  const longest = Array.from({ length: RULER_LIMITS.maxPoints }, (_, index) => ({ x: index, y: 0 }));
  assert.equal(readRulerPoints(longest)?.length, RULER_LIMITS.maxPoints);
  for (const value of [
    undefined, null, {}, 'x', [], [...longest, { x: 0, y: 0 }], [null], [[1, 2]], [{ x: 1 }], [{ x: '1', y: 2 }],
    [{ x: 1.5, y: 2 }], [{ x: 1, y: RULER_LIMITS.maxCoordinate + 1 }], [{ x: 1, y: Number.POSITIVE_INFINITY }], [{ x: 1, y: 2 }, { x: Number.NaN, y: 2 }],
  ]) {
    assert.equal(readRulerPoints(value), null, JSON.stringify(value));
  }
});

test('the table sees every ruler, but the master\'s with any point under the fog', () => {
  const applied = applyFog([], { mode: 'reveal', shape: { kind: 'rect', x: 0, y: 0, width: 200, height: 200 } }, 600, 400);
  assert.ok('revealed' in applied);
  const fog = { enabled: true, revealed: applied.revealed };
  const lit = [at(0, 0), at(2, 2)];
  const leaving = [at(0, 0), at(8, 2), at(2, 2)];
  assert.equal(isRulerVisible({ byMaster: true, points: lit }, 'player', fog), true);
  assert.equal(isRulerVisible({ byMaster: true, points: leaving }, 'player', fog), false);
  assert.equal(isRulerVisible({ byMaster: true, points: leaving }, 'player', { ...fog, enabled: false }), true);
  assert.equal(isRulerVisible({ byMaster: true, points: leaving }, 'player'), true);
  assert.equal(isRulerVisible({ byMaster: false, points: leaving }, 'player', fog), true);
  assert.equal(isRulerVisible({ byMaster: false, points: leaving }, 'master', fog), true);
});
