import type { InventoryItemFields, InventoryItemPatch } from '@quest-fast/shared';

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
