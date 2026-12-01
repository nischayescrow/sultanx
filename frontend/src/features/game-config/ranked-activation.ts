import api from "../../lib/api";

/** BF34b NEW-2 · ADM-04: the data bar for one mode (game `RankedBarSnapshot`). */
export type RankedBar = {
  mode: string;
  measured_at: string;
  go_live_at: string | null;
  days_live: number;
  weeks_live: number;
  matches: number;
  exploit_matches: number;
  exploit_pct: number | null;
  mean_match_s: number | null;
  variation_pct: number | null;
  checks: { live_or_volume: boolean; exploit: boolean; variation: boolean };
  met: boolean;
};

export type RankedModeView = {
  mode: string;
  name: string;
  live: boolean;
  ranked_enabled: boolean;
  bar: RankedBar;
  alert: { sent_at: string; mail_result: string | null } | null;
  last_approval: {
    approved_by: string | null;
    approver_role: string | null;
    approved_at: string;
    reason: string | null;
    lobby_version: number | null;
    /** Name from the admin BFF (staff id → name). */
    approved_by_name?: string | null;
    /** The data bar at approval time (game `RankedBarSnapshot`). */
    snapshot?: Partial<RankedBar> | null;
  } | null;
};

export type RankedOverview = {
  bar: {
    weeks_live: number;
    matches: number;
    exploit_pct_below: number;
    variation_pct_below: number;
  };
  approver_role: string;
  modes: RankedModeView[];
};

export const fetchRankedActivation = () =>
  api.get<{ data: RankedOverview }>("/admin/ranked-activation");

/** LEAD (Bilkesh) or ADMIN; the reason is the approval record. */
export const activateRanked = (mode: string, reason: string) =>
  api.post<{ data: RankedModeView }>(
    `/admin/ranked-activation/${encodeURIComponent(mode)}/activate`,
    { reason },
  );
