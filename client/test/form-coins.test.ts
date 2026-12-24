import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCoinDelta } from '@quest-fast/shared';
import { formCoins } from '../src/lib/form-coins.ts';

const stored = { cp: 0, sp: 0, ep: 0, gp: 122, pp: 0 };

test('an unchanged coin form sends no coins, so a transfer made meanwhile is kept', () => {
  const values = { cp: '0', sp: '0', ep: '0', gp: '122', pp: '0' };
  assert.deepEqual(formCoins(values, stored), {});
  assert.deepEqual(formCoins({ ...values, gp: '0122' }, stored), {});
});

test('a changed coin sends the delta against the snapshot the form opened with', () => {
  const values = { cp: '0', sp: '0', ep: '0', gp: '100', pp: '2' };
  assert.deepEqual(formCoins(values, stored), { coinsDelta: { gp: -22, pp: 2 } });
});

test('a coin edit after an opening snapshot adds to a transfer that landed meanwhile', () => {
  const snapshot = { ...stored, gp: 10 };
  const values = { cp: '0', sp: '0', ep: '0', gp: '15', pp: '0' };
  const fields = formCoins(values, snapshot);
  assert.deepEqual(fields, { coinsDelta: { gp: 5 } });
  const current = { ...stored, gp: 20 };
  assert.ok(fields.coinsDelta);
  const applied = applyCoinDelta(current, fields.coinsDelta);
  assert.ok('coins' in applied);
  assert.equal(applied.coins.gp, 25);
});

test('a new character sends its starting coins', () => {
  const values = { cp: '3', sp: '0', ep: '0', gp: '10', pp: '0' };
  assert.deepEqual(formCoins(values, null), { coins: { cp: 3, sp: 0, ep: 0, gp: 10, pp: 0 } });
});
