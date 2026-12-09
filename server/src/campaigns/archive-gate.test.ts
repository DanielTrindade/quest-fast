import test from 'node:test';
import assert from 'node:assert/strict';
import { closeWrites, openWrites, startWrite } from './archive-gate.ts';

test('closing waits for the writes under way and refuses new ones until opened again', async () => {
  const db = {};
  const end = startWrite(db, 'c1')!;
  const closing = closeWrites(db, 'c1', 1000);
  assert.equal(startWrite(db, 'c1'), null, 'no new write while closing');
  assert.ok(startWrite(db, 'c2'), 'another campaign writes as usual');
  end();
  assert.equal(await closing, true);
  openWrites(db, 'c1');
  assert.ok(startWrite(db, 'c1'));
});

test('a write that never ends makes closing give up and opens writes again', async () => {
  const db = {};
  startWrite(db, 'c1');
  assert.equal(await closeWrites(db, 'c1', 10), false);
  assert.ok(startWrite(db, 'c1'), 'writes are open again');
});

test('ending a write twice counts once', async () => {
  const db = {};
  const first = startWrite(db, 'c1')!;
  startWrite(db, 'c1');
  first();
  first();
  assert.equal(await closeWrites(db, 'c1', 10), false, 'the second write is still under way');
});
