/** The campaign inventory is cached apart; `inventory.changed` invalidates it with the sheets. */
export const inventoryKey = (campaignId: string) => ['inventory', campaignId] as const;
