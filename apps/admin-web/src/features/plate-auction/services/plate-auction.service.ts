import api from "../../../lib/api";

export type AuctionStatus = "scheduled" | "live" | "closed" | "cancelled";
export type CrownKind = "single" | "two_digit" | "quad" | "ramadan" | "headline" | "name";

/** One auction as DriftGame lists it (`PlateAuctionSummary`, M20). */
export type PlateAuctionRow = {
  id: string;
  plateKey: string;
  country: string;
  code: string;
  number: string;
  display: string;
  kind: "crown" | "two_digit";
  crownKind: CrownKind;
  batchId: string | null;
  status: AuctionStatus;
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
};

/** DriftGame config `plates`: the Crown rules (#13–#17) and the 2-digit batch rules (#31). */
export type AuctionRules = {
  crown: {
    min_bid: number;
    step: number;
    min_hours: number;
    max_hours: number;
    anti_snipe_seconds: number;
    vip_window_hours: number;
  };
  two_digit: { batch_size: number; reserve: number; step: number; hours: number; lead_cap: number };
  version: number;
};

export type BatchType = "headline" | "two_digit";

/** DriftGame `two-digit-week` (#31): 2-digit auctions in the country's week (Monday 00:00 GST), the cap and the lead cap. */
export type TwoDigitWeek = {
  country: string;
  weekStart: string;
  weekEnd: string;
  count: number;
  cap: number;
  leadCap: number;
};

export type CrownBatchPayload = {
  batchType?: BatchType;
  plates: { country: string; code?: string; number: string }[];
  startsAt?: string;
  durationHours?: number;
};

export const fetchAuctions = (limit = 200) =>
  api.get<{ data: PlateAuctionRow[]; total: number }>(`/admin/plate-auction/findall?limit=${limit}`);

export const fetchAuctionRules = () => api.get<{ data: AuctionRules }>(`/admin/plate-auction/rules`);

export const fetchTwoDigitWeek = (country: string, at?: string) => {
  const q = new URLSearchParams({ country });
  if (at) q.set("at", at);
  return api.get<{ data: TwoDigitWeek }>(`/admin/plate-auction/two-digit-week?${q.toString()}`);
};

export const scheduleCrownBatch = (data: CrownBatchPayload) =>
  api.post<{ message: string; data: PlateAuctionRow[] }>(`/admin/plate-auction/batch`, data);

export const closeAuction = (id: string) =>
  api.post<{ message: string }>(`/admin/plate-auction/close/${encodeURIComponent(id)}`);

export const cancelAuction = (id: string) =>
  api.post<{ message: string }>(`/admin/plate-auction/cancel/${encodeURIComponent(id)}`);
