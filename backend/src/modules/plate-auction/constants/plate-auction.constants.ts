export const PLATE_AUCTION_DEFAULTS = {
  currency: 'RG' as const,
  minBidRg: 1000,
  bidIncrementRg: 100,
  reservePriceRg: 5000,
  antiSnipeExtensionMs: 2 * 60 * 1000,
  durationHours: 48,
  antiSnipeWindowMs: 2 * 60 * 1000,
};

/** Same wallet idempotency keys as DriftGame: one debit and one refund per bid. */
export const PLATE_AUCTION_WALLET_KEYS = {
  debit: (bidId: string) => `plate-auction:debit:${bidId}`,
  refund: (bidId: string) => `plate-auction:refund:${bidId}`,
};

/** DriftGame's per-auction mutex; admin close/cancel must hold it too. */
export const PLATE_AUCTION_LOCK = {
  key: (auctionId: string) => `plate-auction:lock:${auctionId}`,
  ttlMs: 15_000,
  adminWaitMs: 3_000,
  retryDelayMs: 100,
};

export const PLATE_AUCTION_CACHE_KEYS = {
  activeList: 'plate-auction:list:active',
  byId: (id: string) => `plate-auction:${id}`,
};
