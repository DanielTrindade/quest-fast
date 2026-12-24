import type { InventoryItemFields, InventoryItemPatch } from '@quest-fast/shared';

/** The quantity was edited, but not over the one now there (`seen` is the last the editor was shown): it has to be checked first. */
export function editsStaleQuantity(opened: InventoryItemFields, next: InventoryItemFields, seen: number, live: number): boolean {
  return next.quantity !== opened.quantity && live !== seen;
}

/**
 * Only what the editor changed since the form opened: a note saved after
 * someone took part of the item must not bring the old quantity back, nor
 * must undoing the edit after a conflict. `seen` is the quantity last shown.
 */
export function itemChanges(opened: InventoryItemFields, next: InventoryItemFields, seen = opened.quantity): InventoryItemPatch {
  return {
    ...(next.name === opened.name ? {} : { name: next.name }),
    ...(next.note === opened.note ? {} : { note: next.note }),
    ...(next.quantity === opened.quantity ? {} : { quantity: next.quantity, quantityFrom: seen }),
  };
}
