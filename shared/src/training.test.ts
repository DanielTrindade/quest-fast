import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_TRAINING_FACTS, trainingComplete, trainingStepIds, trainingSteps } from './training.ts';

test('players do the three table actions; masters also run the fight', () => {
  assert.deepEqual(trainingStepIds('player'), ['roll', 'attack', 'move']);
  assert.deepEqual(trainingStepIds(null), ['roll', 'attack', 'move']);
  assert.deepEqual(trainingStepIds('master'), ['roll', 'attack', 'move', 'damage', 'turn']);
  assert.deepEqual(trainingStepIds('both'), ['roll', 'attack', 'move', 'damage', 'turn']);
});

test('steps show what the server confirmed, in order', () => {
  assert.deepEqual(trainingSteps('player', { ...NO_TRAINING_FACTS, attack: true }), [
    { id: 'roll', done: false },
    { id: 'attack', done: true },
    { id: 'move', done: false },
  ]);
  assert.equal(trainingComplete('player', { ...NO_TRAINING_FACTS, roll: true, attack: true }), false);
  assert.equal(trainingComplete('player', { ...NO_TRAINING_FACTS, roll: true, attack: true, move: true }), true);
  assert.equal(trainingComplete('master', { ...NO_TRAINING_FACTS, roll: true, attack: true, move: true }), false);
  assert.equal(
    trainingComplete('master', { roll: true, attack: true, move: true, damage: true, turn: true }),
    true,
  );
});
