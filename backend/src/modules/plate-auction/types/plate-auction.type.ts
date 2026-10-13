export enum PlateAuctionStatus {
  SCHEDULED = 'scheduled',
  LIVE = 'live',
  CLOSED = 'closed',
  CANCELLED = 'cancelled',
}

export enum PlateAuctionCloseReason {
  RESERVE_MET = 'reserve_met',
  RESERVE_NOT_MET = 'reserve_not_met',
  CANCELLED = 'cancelled',
}

export enum PlateBidStatus {
  /** Reserved before the RG debit; never returned by player-facing reads. */
  PENDING = 'pending',
  ACTIVE = 'active',
  OUTBID = 'outbid',
  WON = 'won',
  REFUNDED = 'refunded',
}

export type PlateAuctionSummary = {
  id: string;
  plateAssetId: number;
  seasonId: number;
  status: PlateAuctionStatus;
  startsAt: Date;
  endsAt: Date;
  reservePrice: number;
  minBid: number;
  bidIncrement: number;
  currentHighestBid: number;
  currentHighestBidderId: string | null;
  bidCount: number;
  reserveMet: boolean;
  winnerUserId: string | null;
  finalPrice: number | null;
};

export type PlaceBidResult = {
  auctionId: string;
  bidId: string;
  amount: number;
  currentHighestBid: number;
  endsAt: Date;
  antiSnipeApplied: boolean;
  walletTransactionId: string;
};
