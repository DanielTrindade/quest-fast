import type { InventoryItemFields, InventoryItemPatch } from '@quest-fast/shared';

/** The quantity was edited, but over one that is no longer there: whoever edits has to check it first. */
export function editsStaleQuantity(base: InventoryItemFields, live: InventoryItemFields, next: InventoryItemFields): boolean {
  return next.quantity !== base.quantity && live.quantity !== base.quantity;
}

/**
 * Only what the editor changed since the form opened: a note saved after
 * someone took part of the item must not bring the old quantity back.
 */
export function itemChanges(opened: InventoryItemFields, next: InventoryItemFields): InventoryItemPatch {
  return {
    ...(next.name === opened.name ? {} : { name: next.name }),
    ...(next.note === opened.note ? {} : { note: next.note }),
    ...(next.quantity === opened.quantity ? {} : { quantity: next.quantity, quantityFrom: opened.quantity }),
  };
}
