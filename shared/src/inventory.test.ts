import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INVENTORY_LIMITS,
  applyCoinDelta,
  coinChangeMessage,
  coinDeltaBetween,
  moveItemQuantity,
  negateCoins,
  parseCoinAmounts,
  parseCoinDelta,
  parseInventoryItem,
  parseInventoryItemPatch,
  parseInventoryTransfer,
} from './inventory.ts';
import { CHARACTER_LIMITS, type Coins } from './sheet.ts';

const empty = (): Coins => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });

test('an item is stored with trimmed name and note and an optional note defaults empty', () => {
  const parsed = parseInventoryItem({ name: '  Poção de cura ', quantity: 3 });
  assert.ok('item' in parsed);
  assert.deepEqual(parsed.item, { name: 'Poção de cura', quantity: 3, note: '' });
  const noted = parseInventoryItem({ name: 'Corda', quantity: 1, note: '  15 m  ' });
  assert.ok('item' in noted);
  assert.equal(noted.item.note, '15 m');
});

test('an item needs a name, and quantity and note respect their limits', () => {
  for (const raw of [
    null,
    {},
    { name: '   ', quantity: 1 },
    { name: 'a'.repeat(INVENTORY_LIMITS.name + 1), quantity: 1 },
    { name: 'Corda', quantity: 0 },
    { name: 'Corda', quantity: 1.5 },
    { name: 'Corda', quantity: INVENTORY_LIMITS.quantity.max + 1 },
    { name: 'Corda', quantity: '2' },
    { name: 'Corda', quantity: 1, note: 42 },
    { name: 'Corda', quantity: 1, note: 'n'.repeat(INVENTORY_LIMITS.note + 1) },
  ]) {
    const parsed = parseInventoryItem(raw);
    assert.ok('errors' in parsed, JSON.stringify(raw).slice(0, 80));
    assert.ok(Object.values(parsed.errors).length > 0);
  }
  const boundary = parseInventoryItem({ name: 'a'.repeat(INVENTORY_LIMITS.name), quantity: INVENTORY_LIMITS.quantity.max, note: 'n'.repeat(INVENTORY_LIMITS.note) });
  assert.ok('item' in boundary);
});

test('an item patch touches only the fields sent', () => {
  assert.deepEqual(parseInventoryItemPatch({ quantity: 5, quantityFrom: 3 }), { patch: { quantity: 5 }, quantityFrom: 3 });
  assert.deepEqual(parseInventoryItemPatch({ note: 'Azul' }), { patch: { note: 'Azul' } });
  assert.ok('errors' in parseInventoryItemPatch({ quantity: 5 }));
  assert.deepEqual(parseInventoryItemPatch({}), { patch: {} });
  assert.ok('errors' in parseInventoryItemPatch({ name: '' }));
  assert.ok('errors' in parseInventoryItemPatch({ note: 'n'.repeat(INVENTORY_LIMITS.note + 1) }));
});

test('a coin delta is computed only from the denominations that changed', () => {
  const before = { cp: 1, sp: 2, ep: 0, gp: 10, pp: 0 };
  const after = { cp: 1, sp: 0, ep: 0, gp: 25, pp: 1 };
  assert.deepEqual(coinDeltaBetween(before, after), { sp: -2, gp: 15, pp: 1 });
  assert.deepEqual(coinDeltaBetween(before, before), {});
  assert.deepEqual(negateCoins({ gp: 4, sp: 0 }), { gp: -4 });
});

test('applying a delta refuses an insufficient balance or an overflow instead of truncating', () => {
  const current = { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 };
  assert.deepEqual(applyCoinDelta(current, { gp: 3 }), { coins: { ...empty(), gp: 8 } });
  const insufficient = applyCoinDelta(current, { gp: -6 });
  assert.ok('error' in insufficient);
  assert.deepEqual(insufficient.error, { coin: 'gp', reason: 'insufficient' });
  assert.match(coinChangeMessage(insufficient.error), /ouro/);

  const full = { ...empty(), pp: CHARACTER_LIMITS.coins };
  const overflow = applyCoinDelta(full, { pp: 1 });
  assert.ok('error' in overflow);
  assert.deepEqual(overflow.error, { coin: 'pp', reason: 'overflow' });
  assert.match(coinChangeMessage(overflow.error), /999\.999/);
});

test('a failed delta changes no denomination at all', () => {
  const current = { cp: 0, sp: 0, ep: 0, gp: 10, pp: 0 };
  const result = applyCoinDelta(current, { gp: 5, cp: -1 });
  assert.ok('error' in result);
  assert.equal(current.gp, 10);
  assert.equal(current.cp, 0);
});

test('a signed delta accepts negative changes and rejects zero or malformed ones', () => {
  assert.deepEqual(parseCoinDelta({ gp: 10, cp: -2 }), { delta: { cp: -2, gp: 10 } });
  assert.ok('error' in parseCoinDelta({ gp: 0 }));
  assert.ok('error' in parseCoinDelta({}));
  assert.ok('error' in parseCoinDelta(null));
  assert.ok('error' in parseCoinDelta({ gp: 1.5 }));
  assert.ok('error' in parseCoinDelta({ gp: CHARACTER_LIMITS.coins + 1 }));
  assert.ok('error' in parseCoinDelta({ gp: -CHARACTER_LIMITS.coins - 1 }));
});

test('coin amounts to move are non-negative and need at least one positive denomination', () => {
  assert.deepEqual(parseCoinAmounts({ gp: 5 }), { coins: { gp: 5 } });
  assert.ok('error' in parseCoinAmounts({ gp: -1 }));
  assert.ok('error' in parseCoinAmounts({ gp: 0 }));
  assert.ok('error' in parseCoinAmounts({}));
});

test('moving part of a quantity keeps the remainder; moving more than exists is refused', () => {
  assert.deepEqual(moveItemQuantity(5, 2), { remaining: 3 });
  assert.deepEqual(moveItemQuantity(5, 5), { remaining: 0 });
  assert.deepEqual(moveItemQuantity(5, 6), { error: 'insufficient' });
  assert.deepEqual(moveItemQuantity(5, 0), { error: 'invalid' });
  assert.deepEqual(moveItemQuantity(5, 1.5), { error: 'invalid' });
});

test('a transfer request names the item or the coins and the direction', () => {
  assert.deepEqual(
    parseInventoryTransfer({ kind: 'item', itemId: 'i1', quantity: 2, direction: 'toCharacter', characterId: 'c1' }),
    { transfer: { kind: 'item', itemId: 'i1', quantity: 2, direction: 'toCharacter', characterId: 'c1' } },
  );
  assert.deepEqual(
    parseInventoryTransfer({ kind: 'item', itemId: 'i1', quantity: 2, direction: 'toChest' }),
    { transfer: { kind: 'item', itemId: 'i1', quantity: 2, direction: 'toChest' } },
  );
  assert.deepEqual(
    parseInventoryTransfer({ kind: 'coins', direction: 'toChest', characterId: 'c1', coins: { gp: 3 } }),
    { transfer: { kind: 'coins', direction: 'toChest', characterId: 'c1', coins: { gp: 3 } } },
  );
  for (const raw of [
    null,
    { kind: 'item', itemId: 'i1', quantity: 1, direction: 'sideways' },
    { kind: 'item', itemId: '', quantity: 1, direction: 'toChest' },
    { kind: 'item', itemId: 'i1', quantity: 0, direction: 'toChest' },
    { kind: 'item', itemId: 'i1', quantity: 1, direction: 'toCharacter' },
    { kind: 'coins', direction: 'toCharacter', coins: { gp: 1 } },
    { kind: 'coins', direction: 'toCharacter', characterId: 'c1', coins: { gp: -1 } },
    { kind: 'coins', direction: 'toCharacter', characterId: 'c1', coins: {} },
    { kind: 'gold', direction: 'toChest' },
  ]) {
    assert.ok('error' in parseInventoryTransfer(raw), JSON.stringify(raw));
  }
});
