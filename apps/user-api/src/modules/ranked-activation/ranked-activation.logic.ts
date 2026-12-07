/**
 * BF34b NEW-2: the ranked-activation data bar for Royal Chase and DHC Mini
 * (Game Modes Structure #23 / #24; Ashish 2026-11-30 #1).
 *
 * - Counted from the day the mode goes live: 4 weeks live OR 50,000 matches
 *   (whichever first), AND exploit reports < 0.5 % of matches, AND
 *   match-length variation < 25 %.
 * - Match-length variation = standard deviation ÷ mean of the completed match
 *   times of the mode over the window.
 * - Exploit % = matches with a Cheating report or an anti-cheat hold (each
 *   match counted once) ÷ all matches of the mode in the window.
 * - Bilkesh (Live Ops manager, LEAD) approves the switch.
 */
export const RANKED_MODES = ['royal_chase', 'dhc_mini'] as const;
export type RankedMode = (typeof RANKED_MODES)[number];

export const RANKED_MODE_NAMES: Readonly<Record<RankedMode, string>> = {
  royal_chase: 'Royal Chase',
  dhc_mini: 'DHC Mini',
};

export const RANKED_BAR = {
  weeks_live: 4,
  matches: 50_000,
  /** Exploit reports must stay below this % of matches. */
  exploit_pct_below: 0.5,
  /** Match-length variation must stay below this %. */
  variation_pct_below: 25,
} as const;

const DAY_MS = 86_400_000;

/** What the database gives for one mode over its window. */
export interface RankedModeStats {
  /** First activation of a Lobby Config with the mode on; null = never live. */
  goLiveAt: Date | null;
  /** Completed matches of the mode since go-live. */
  matches: number;
  /** Of those, matches with a Cheating report or an anti-cheat hold. */
  exploitMatches: number;
  /** Mean and population standard deviation of the match times (seconds). */
  meanS: number | null;
  stdevS: number | null;
}

/** The numbers shown on ADM-04 and stored with an approval (the snapshot). */
export interface RankedBarSnapshot {
  mode: RankedMode;
  measured_at: string;
  go_live_at: string | null;
  days_live: number;
  weeks_live: number;
  matches: number;
  exploit_matches: number;
  exploit_pct: number | null;
  mean_match_s: number | null;
  variation_pct: number | null;
  checks: {
    live_or_volume: boolean;
    exploit: boolean;
    variation: boolean;
  };
  met: boolean;
}

const round = (v: number, places: number) => {
  const f = 10 ** places;
  return Math.round(v * f) / f;
};

/** Evaluates the bar; checks compare the raw values, the shown values are rounded. */
export function evaluateRankedBar(
  mode: RankedMode,
  stats: RankedModeStats,
  now: Date,
): RankedBarSnapshot {
  const liveMs = stats.goLiveAt
    ? Math.max(0, now.getTime() - stats.goLiveAt.getTime())
    : 0;
  const days = liveMs / DAY_MS;
  const exploit =
    stats.matches > 0 ? (stats.exploitMatches / stats.matches) * 100 : null;
  const variation =
    stats.matches >= 2 &&
    stats.meanS !== null &&
    stats.stdevS !== null &&
    stats.meanS > 0
      ? (stats.stdevS / stats.meanS) * 100
      : null;

  const checks = {
    live_or_volume:
      stats.goLiveAt !== null &&
      (days >= RANKED_BAR.weeks_live * 7 ||
        stats.matches >= RANKED_BAR.matches),
    exploit: exploit !== null && exploit < RANKED_BAR.exploit_pct_below,
    variation: variation !== null && variation < RANKED_BAR.variation_pct_below,
  };
  return {
    mode,
    measured_at: now.toISOString(),
    go_live_at: stats.goLiveAt ? stats.goLiveAt.toISOString() : null,
    days_live: Math.floor(days),
    weeks_live: round(days / 7, 1),
    matches: stats.matches,
    exploit_matches: stats.exploitMatches,
    exploit_pct: exploit === null ? null : round(exploit, 2),
    mean_match_s: stats.meanS === null ? null : round(stats.meanS, 1),
    variation_pct: variation === null ? null : round(variation, 1),
    checks,
    met: checks.live_or_volume && checks.exploit && checks.variation,
  };
}
