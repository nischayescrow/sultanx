/** Plate auction defaults from economy sheet (RG currency, 2026-08-30). */
export const PLATE_AUCTION_DEFAULTS = {
  currency: 'RG' as const,
  minBidRg: 1000,
  bidIncrementRg: 100,
  reservePriceRg: 5000,
  antiSnipeExtensionMs: 2 * 60 * 1000,
  durationHours: 48,
  antiSnipeWindowMs: 2 * 60 * 1000,
  /** Close attempts before an auction is left for admin attention. */
  maxCloseAttempts: 5,
};

/**
 * Wallet idempotency keys, one debit and one refund per bid id. Every refund
 * path (outbid, self-raise, rollback, close sweep) shares the refund key, so
 * a bid can never be refunded twice.
 */
export const PLATE_AUCTION_WALLET_KEYS = {
  debit: (bidId: string) => `plate-auction:debit:${bidId}`,
  refund: (bidId: string) => `plate-auction:refund:${bidId}`,
};

/** Per-auction mutex serializing bids and close (multi-instance safe). */
export const PLATE_AUCTION_LOCK = {
  key: (auctionId: string) => `plate-auction:lock:${auctionId}`,
  ttlMs: 15_000,
  bidWaitMs: 3_000,
  /** Admin close/cancel waits a little longer for an in-flight bid. */
  adminWaitMs: 3_000,
  retryDelayMs: 100,
};

export const PLATE_AUCTION_CACHE_KEYS = {
  activeList: 'plate-auction:list:active',
  byId: (id: string) => `plate-auction:${id}`,
};
