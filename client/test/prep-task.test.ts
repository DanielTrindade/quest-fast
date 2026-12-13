import test from 'node:test';
import assert from 'node:assert/strict';
import type { SceneSummary } from '@quest-fast/shared';
import { prepTask } from '../src/lib/prep-task.ts';

function scene(active: boolean): SceneSummary {
  return { id: 's1', name: 'Estrada', mapUrl: '/m.png', mapWidth: 1500, mapHeight: 1000, active, createdAt: '2026-12-12T00:00:00.000Z' };
}

test('the master of a table with no scene is asked for the first map, whatever role was picked', () => {
  assert.equal(prepTask({ writes: true, guiding: true, scenes: [] }), 'send-map');
});

test('with a scene and none open, the task is opening it', () => {
  assert.equal(prepTask({ writes: true, guiding: true, scenes: [scene(false)] }), 'open-scene');
  assert.equal(prepTask({ writes: true, guiding: true, scenes: [scene(true)] }), null);
});

test('no task in an archived campaign, once put aside, or while the scenes load', () => {
  assert.equal(prepTask({ writes: false, guiding: true, scenes: [] }), null);
  assert.equal(prepTask({ writes: true, guiding: false, scenes: [] }), null);
  assert.equal(prepTask({ writes: true, guiding: true, scenes: undefined }), null);
});
