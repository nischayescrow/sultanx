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
  /** Reserved by DriftGame before the RG debit (bid in flight). */
  PENDING = 'pending',
  ACTIVE = 'active',
  OUTBID = 'outbid',
  WON = 'won',
  REFUNDED = 'refunded',
}

export type PlateAuctionDoc = {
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
  closeReason?: PlateAuctionCloseReason | null;
  closeAttempts: number;
  lastCloseError: string | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type PlateAuctionFindAllResType = {
  data: PlateAuctionDoc[];
  total: number;
  page: number;
  limit: number;
};
