/**
 * Plate auction constants. Prices, steps, durations, the VIP window and the
 * 2-digit batch rules live in admin config (`plates.crown`,
 * `plates.two_digit`; M20).
 */
export const PLATE_AUCTION_DEFAULTS = {
  currency: 'RG' as const,
  /** Crown auctions run 24–72 h; 48 h when live ops sets no length. */
  durationHours: 48,
  /** Close attempts before an auction is left for admin attention. */
  maxCloseAttempts: 5,
  /** Plates per admin batch call. */
  maxBatch: 50,
};

/**
 * Wallet idempotency keys on the game ledger: one escrow debit per bid
 * action, one refund per escrow (close or cancel), so nothing moves twice.
 * `orphan` returns a debit whose escrow row was never written.
 */
export const PLATE_AUCTION_WALLET_KEYS = {
  debit: (bidId: string) => `plate-auction:debit:${bidId}`,
  refund: (escrowId: string) => `plate-auction:refund:escrow:${escrowId}`,
  orphan: (bidId: string) => `plate-auction:refund:${bidId}`,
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
