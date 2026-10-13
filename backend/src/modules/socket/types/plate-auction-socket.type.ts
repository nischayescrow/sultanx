/** Client ↔ server Socket.IO event names for plate auctions. */
export const PLATE_AUCTION_SOCKET_EVENTS = {
  BID_UPDATED: 'plate-auction:bid-updated',
  TIMER_EXTENDED: 'plate-auction:timer-extended',
  ENDED: 'plate-auction:ended',
  OPENED: 'plate-auction:opened',
} as const;

export type PlateAuctionBidUpdatedPayload = {
  auctionId: string;
  plateAssetId: number;
  bidId: string;
  amount: number;
  bidderUserId: string;
  currentHighestBid: number;
  bidCount: number;
  endsAt: string;
  antiSnipeApplied: boolean;
};

export type PlateAuctionTimerExtendedPayload = {
  auctionId: string;
  plateAssetId: number;
  endsAt: string;
  extendedByMs: number;
};

export type PlateAuctionEndedPayload = {
  auctionId: string;
  plateAssetId: number;
  reserveMet: boolean;
  winnerUserId: string | null;
  finalPrice: number | null;
  closeReason: string;
};

export type PlateAuctionOpenedPayload = {
  auctionId: string;
  plateAssetId: number;
  seasonId: number;
  startsAt: string;
  endsAt: string;
  reservePrice: number;
  minBid: number;
  bidIncrement: number;
};

export function getPlateAuctionRoom(auctionId: string): string {
  return `plate-auction:${auctionId}`;
}

export function getPlateAuctionLiveRoom(): string {
  return 'plate-auction:live';
}
