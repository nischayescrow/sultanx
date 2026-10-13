/** Plate auction defaults from economy sheet (RG currency, 2026-08-30). */
export const PLATE_AUCTION_DEFAULTS = {
  currency: 'RG' as const,
  minBidRg: 1000,
  bidIncrementRg: 100,
  reservePriceRg: 5000,
  antiSnipeExtensionMs: 2 * 60 * 1000,
  durationHours: 48,
  antiSnipeWindowMs: 2 * 60 * 1000,
};

export const PLATE_AUCTION_CACHE_KEYS = {
  activeList: 'plate-auction:list:active',
  byId: (id: string) => `plate-auction:${id}`,
};
