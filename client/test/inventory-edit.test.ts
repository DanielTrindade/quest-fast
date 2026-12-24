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
  const edited = { ...opened, quantity: 12 };
  assert.equal(editsStaleQuantity(opened, edited, 10, 4), true);
  assert.equal(editsStaleQuantity(opened, { ...opened, note: 'De ferro' }, 10, 4), false);
  assert.equal(editsStaleQuantity(opened, edited, 10, 10), false);
  assert.equal(editsStaleQuantity(opened, edited, 4, 4), false);
});

test('after a conflict the edit goes over the quantity shown, and undoing it sends no quantity', () => {
  assert.deepEqual(itemChanges(opened, { ...opened, quantity: 12 }, 4), { quantity: 12, quantityFrom: 4 });
  assert.deepEqual(itemChanges(opened, { ...opened, note: 'De ferro' }, 4), { note: 'De ferro' });
});
