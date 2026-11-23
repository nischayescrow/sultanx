/** DriftGame plate auction statuses (M20). */
export const PLATE_AUCTION_STATUSES = [
  'scheduled',
  'live',
  'closed',
  'cancelled',
] as const;
export type PlateAuctionStatus = (typeof PLATE_AUCTION_STATUSES)[number];

/** GCC plate countries (DriftGame `PLATE_COUNTRY_CODES`). */
export const PLATE_COUNTRIES = ['UAE', 'KSA', 'KWT', 'QAT', 'BHR', 'OMN'];

/** One auction as DriftGame's admin list returns it (`PlateAuctionSummary`). */
export interface PlateAuctionSummary {
  id: string;
  plateKey: string;
  country: string;
  code: string;
  number: string;
  display: string;
  /** Rules the auction runs on: `crown` (#13–#15) or `two_digit` (#31). */
  kind: 'crown' | 'two_digit';
  crownKind: 'single' | 'two_digit' | 'quad' | 'ramadan' | 'headline' | 'name';
  batchId: string | null;
  status: PlateAuctionStatus;
  startsAt: string;
  endsAt: string;
  vipUntil: string;
  minBid: number;
  bidIncrement: number;
  nextMinBid: number;
  currentHighestBid: number;
  leaderName: string | null;
  bidCount: number;
  reserveMet: boolean;
  winnerName: string | null;
  finalPrice: number | null;
  closeReason: string | null;
  serverNow: string;
}

/** The auction rules from DriftGame config `plates` (Crown + 2-digit batch). */
/** DriftGame `GET plate-auction/admin/two-digit-week` (#31, week = Monday 00:00 GST). */
export interface TwoDigitWeek {
  country: string;
  weekStart: string;
  weekEnd: string;
  count: number;
  cap: number;
  leadCap: number;
}

export interface PlateAuctionRules {
  crown: {
    min_bid: number;
    step: number;
    min_hours: number;
    max_hours: number;
    anti_snipe_seconds: number;
    vip_window_hours: number;
  };
  two_digit: {
    batch_size: number;
    reserve: number;
    step: number;
    hours: number;
    lead_cap: number;
  };
}
