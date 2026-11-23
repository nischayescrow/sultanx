import type { CrownKind } from '../auction-rules';

export enum PlateAuctionStatus {
  SCHEDULED = 'scheduled',
  LIVE = 'live',
  CLOSED = 'closed',
  CANCELLED = 'cancelled',
}

export enum PlateAuctionKind {
  /** Crown rules #13–#15 (1,000 RG, +100, 24–72 h); code A 10–99 too. */
  CROWN = 'crown',
  /** 2-digit batch rules #31 (reserve 500, +50, fixed 24 h, lead cap). */
  TWO_DIGIT = 'two_digit',
}

export enum PlateAuctionCloseReason {
  /** Sold to the highest max. */
  RESERVE_MET = 'reserve_met',
  /** No bids: the plate goes back to the Crown pool (#31). */
  RESERVE_NOT_MET = 'reserve_not_met',
  CANCELLED = 'cancelled',
}

export enum PlateBidStatus {
  /** Reserved before the RG debit; never returned by player-facing reads. */
  PENDING = 'pending',
  ACTIVE = 'active',
  /** Pre-M20 rows (outbid refunds happened at once then). */
  OUTBID = 'outbid',
  WON = 'won',
  REFUNDED = 'refunded',
}

export enum PlateEscrowStatus {
  ACTIVE = 'active',
  WON = 'won',
  REFUNDED = 'refunded',
}

/** STO-26 status of the Captain's bid. */
export type MyBidState = 'leading' | 'outbid' | 'won' | 'refunded';

export type PlateAuctionSummary = {
  id: string;
  plateKey: string;
  country: string;
  code: string;
  number: string;
  display: string;
  kind: PlateAuctionKind;
  /** The Crown list group the app labels (single, two_digit, quad, ramadan, headline, name). */
  crownKind: CrownKind;
  batchId: string | null;
  status: PlateAuctionStatus;
  startsAt: Date;
  endsAt: Date;
  vipUntil: Date;
  minBid: number;
  bidIncrement: number;
  /** The next bid that counts: the opening bid, else price + one step. */
  nextMinBid: number;
  currentHighestBid: number;
  /** Leader's display name only (Captains never see ids of others). */
  leaderName: string | null;
  bidCount: number;
  /** Distinct Captains who bid (one escrow each); the "N bidders" line. */
  bidderCount: number;
  reserveMet: boolean;
  winnerName: string | null;
  finalPrice: number | null;
  closeReason: PlateAuctionCloseReason | null;
  /** The Captain set Remind me on this upcoming auction (STO-24, round 2). */
  reminded: boolean;
  serverNow: Date;
};

export type PlaceBidResult = {
  auctionId: string;
  bidId: string;
  /** Your max after this bid. */
  maxBid: number;
  /** RG in escrow for you now. */
  escrowed: number;
  leading: boolean;
  currentHighestBid: number;
  nextMinBid: number;
  endsAt: Date;
  antiSnipeApplied: boolean;
  replay: boolean;
};
