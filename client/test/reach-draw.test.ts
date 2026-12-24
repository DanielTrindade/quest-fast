import test from 'node:test';
import assert from 'node:assert/strict';
import { reachTiles } from '../src/lib/reach-draw.ts';

test('a reach aligned to the grid is cut into whole squares', () => {
  const tiles = reachTiles({ left: 0, top: 0, right: 40, bottom: 40 }, { cellSize: 20, offsetX: 0, offsetY: 0 });
  assert.deepEqual(tiles, [
    { left: 0, top: 0, right: 20, bottom: 20 },
    { left: 20, top: 0, right: 40, bottom: 20 },
    { left: 0, top: 20, right: 20, bottom: 40 },
    { left: 20, top: 20, right: 40, bottom: 40 },
  ]);
});

test('a reach cut by the map edge still starts its tiles on the grid lines', () => {
  const tiles = reachTiles({ left: 0, top: 0, right: 40, bottom: 20 }, { cellSize: 20, offsetX: 10, offsetY: 20 });
  assert.deepEqual(tiles, [
    { left: 0, top: 0, right: 10, bottom: 20 },
    { left: 10, top: 0, right: 30, bottom: 20 },
    { left: 30, top: 0, right: 40, bottom: 20 },
  ]);
});

test('the last tile is clipped by the right and bottom edges of the reach', () => {
  const tiles = reachTiles({ left: 0, top: 0, right: 35, bottom: 15 }, { cellSize: 20, offsetX: 0, offsetY: 0 });
  assert.deepEqual(tiles, [
    { left: 0, top: 0, right: 20, bottom: 15 },
    { left: 20, top: 0, right: 35, bottom: 15 },
  ]);
});
