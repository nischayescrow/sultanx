/** Game `GET /leaderboard/admin/settings` via the admin proxy (ADM-50, view-only). */
export type LeaderboardSettings = {
  seasonal: {
    min_matches: number;
    top: number;
    window: number;
    percent_min_qualified: number;
    refresh_s: number;
  };
  stats: { min_matches: number; refresh_s: number };
  crew: { min_members: number };
  thresholds: { rank: number; rxp: number }[];
};

/** PlayerRankNo → name (Sultan X 1 … Salik 6). */
export const RANK_NAMES: Record<number, string> = {
  1: "Sultan X",
  2: "Malik",
  3: "Ameer",
  4: "Fursan",
  5: "Saqr",
  6: "Salik",
};

/**
 * Leaderboards GDD R27: telemetry kept for the Top 100, at least 30 days.
 * No server setting exists for it, so the GDD value is shown.
 */
export const TELEMETRY = { top: 100, days_min: 30 };

/** Board checks (Leaderboards GDD R2, R6, R10, R11, R29–R34, #34–#36). */
export const CHECKS: { ok: boolean; text: string }[] = [
  { ok: true, text: "Order is rank, then sub-tier, then RXP; an earlier arrival at the same total ranks higher" },
  { ok: true, text: "Top X% stays hidden until 1,000 Captains qualify" },
  { ok: true, text: "Friends board is hidden when you have no friends, with an Add friends prompt" },
  { ok: true, text: "Ranked matches only: Custom Rooms and Training never count" },
  {
    ok: false,
    // BF29 (Leaderboards #29 / #33, Crew System #15): the Top 10 stamp is the only season-end Crew reward.
    text: "No player placement rewards; the Crew Top 10 stamp on that season's emblem is the only placement reward",
  },
  { ok: false, text: "Mode stat boards have Seasonal and All-Time tabs" },
  { ok: true, text: "Test accounts are hidden from every board" },
  {
    ok: true,
    text: "Rows show position, rank badge and name; other Captains' RXP is always hidden and only your own row shows it (no toggle)",
  },
  { ok: true, text: "An empty photo or photo frame shows the default blank placeholder" },
  { ok: false, text: "No past-season board (Season Archive removed)" },
];
