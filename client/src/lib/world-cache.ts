/** The list and each entry are cached apart; `world.changed` invalidates both. */
export const worldKey = (campaignId: string) => ['world', campaignId] as const;

/** Without an id: every open entry of the campaign. */
export const worldEntryKey = (campaignId: string, entryId?: string) =>
  entryId ? (['world-entry', campaignId, entryId] as const) : (['world-entry', campaignId] as const);
