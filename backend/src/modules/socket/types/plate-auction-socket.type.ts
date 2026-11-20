/** Client ↔ server Socket.IO event names for plate auctions. */
export const PLATE_AUCTION_SOCKET_EVENTS = {
  BID_UPDATED: 'plate-auction:bid-updated',
  TIMER_EXTENDED: 'plate-auction:timer-extended',
  ENDED: 'plate-auction:ended',
  OPENED: 'plate-auction:opened',
} as const;

/**
 * Room payloads carry the public price and the leader's display name only:
 * a Captain's max is never broadcast (M20 Max bid). A client that needs its
 * own standing refetches `GET /v1/plate-auctions/:id`.
 */
export type PlateAuctionBidUpdatedPayload = {
  auctionId: string;
  plateKey: string;
  display: string;
  bidId: string;
  currentHighestBid: number;
  nextMinBid: number;
  leaderName: string | null;
  bidCount: number;
  endsAt: string;
  antiSnipeApplied: boolean;
};

export type PlateAuctionTimerExtendedPayload = {
  auctionId: string;
  plateKey: string;
  endsAt: string;
  extendedByMs: number;
};

export type PlateAuctionEndedPayload = {
  auctionId: string;
  plateKey: string;
  display: string;
  reserveMet: boolean;
  winnerName: string | null;
  finalPrice: number | null;
  closeReason: string;
};

export type PlateAuctionOpenedPayload = {
  auctionId: string;
  plateKey: string;
  display: string;
  kind: string;
  startsAt: string;
  endsAt: string;
  vipUntil: string;
  minBid: number;
  bidIncrement: number;
};

export function getPlateAuctionRoom(auctionId: string): string {
  return `plate-auction:${auctionId}`;
}

export function getPlateAuctionLiveRoom(): string {
  return 'plate-auction:live';
}
