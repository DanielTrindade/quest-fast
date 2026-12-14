import test from 'node:test';
import assert from 'node:assert/strict';
import { formCoins } from '../src/lib/form-coins.ts';

const stored = { cp: 0, sp: 0, ep: 0, gp: 122, pp: 0 };

test('an unchanged coin form sends no coins, so a transfer made meanwhile is kept', () => {
  const values = { cp: '0', sp: '0', ep: '0', gp: '122', pp: '0' };
  assert.equal(formCoins(values, stored), undefined);
  assert.equal(formCoins({ ...values, gp: '0122' }, stored), undefined);
});

test('a changed coin sends the whole purse', () => {
  const values = { cp: '0', sp: '0', ep: '0', gp: '100', pp: '2' };
  assert.deepEqual(formCoins(values, stored), { cp: 0, sp: 0, ep: 0, gp: 100, pp: 2 });
});

test('a new character sends its starting coins', () => {
  const values = { cp: '3', sp: '0', ep: '0', gp: '10', pp: '0' };
  assert.deepEqual(formCoins(values, null), { cp: 3, sp: 0, ep: 0, gp: 10, pp: 0 });
});
