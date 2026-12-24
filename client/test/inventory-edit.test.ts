import test from 'node:test';
import assert from 'node:assert/strict';
import { editsStaleQuantity, itemChanges } from '../src/lib/inventory-edit.ts';

const opened = { name: 'Flechas', quantity: 10, note: 'De prata' };

test('editing the name or the note does not send the quantity', () => {
  assert.deepEqual(itemChanges(opened, { ...opened, note: 'De ferro' }), { note: 'De ferro' });
  assert.deepEqual(itemChanges(opened, { ...opened, name: 'Virotes', note: '' }), { name: 'Virotes', note: '' });
});

test('a changed quantity goes with the one the form opened with', () => {
  assert.deepEqual(itemChanges(opened, { ...opened, quantity: 12 }), { quantity: 12, quantityFrom: 10 });
});

test('an unchanged item sends nothing', () => {
  assert.deepEqual(itemChanges(opened, { ...opened }), {});
});

test('only a quantity edited over one that changed meanwhile has to be checked again', () => {
  const live = { ...opened, quantity: 4 };
  assert.equal(editsStaleQuantity(opened, live, { ...opened, quantity: 12 }), true);
  assert.equal(editsStaleQuantity(opened, live, { ...opened, note: 'De ferro' }), false);
  assert.equal(editsStaleQuantity(opened, opened, { ...opened, quantity: 12 }), false);
});
