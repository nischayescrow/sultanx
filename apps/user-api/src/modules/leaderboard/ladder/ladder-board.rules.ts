/**
 * M14 Leaderboards (GDD Leaderboards, LOCKED 2026-10-22). Pure rules, no IO.
 */

/** R3: ranked matches this season before a Captain shows on Seasonal. */
export const LADDER_MIN_MATCHES = 5;

/** R18: ranked matches in the mode before a Captain shows on a stat board. */
export const STAT_MIN_MATCHES = 1;

/** R4: rows on the top list, and players above / below the pinned own row. */
export const LADDER_TOP = 100;
export const LADDER_WINDOW = 25;

/** R6: 'Top X%' stays hidden until this many Captains qualify. */
export const PERCENT_MIN_QUALIFIED = 1000;

/** R19 / R21 snapshot ages. */
export const SEASONAL_SNAPSHOT_MS = 60_000;
export const STAT_SNAPSHOT_MS = 5 * 60_000;

/**
 * Leaderboards #35: rows show position, rank badge and name; other Captains'
 * RXP is always hidden and only the own row shows it. No admin toggle (the
 * A23 switch is gone; ADM-50 is view-only).
 */
export function showsRxp(rowUserId: string, viewerId: string): boolean {
  return rowUserId === viewerId;
}

export type LadderEntry = {
  userId: string;
  rxp: number;
  /** Time the Captain reached this total (R2 tie-break; earlier wins). */
  reachedAt: number;
};

/** R2: RXP descending, earlier time reaching that total first, then id for a stable order. */
export function compareLadder(a: LadderEntry, b: LadderEntry): number {
  if (b.rxp !== a.rxp) return b.rxp - a.rxp;
  if (a.reachedAt !== b.reachedAt) return a.reachedAt - b.reachedAt;
  return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
}

export function sortLadder<T extends LadderEntry>(rows: readonly T[]): T[] {
  return [...rows].sort(compareLadder);
}

/**
 * R6: ceil(position ÷ qualified × 100), minimum 1%; null (hidden) below
 * 1,000 qualified Captains or for an unplaced Captain.
 */
export function topPercent(
  position: number | null,
  qualified: number,
): number | null {
  if (!position || position < 1) return null;
  if (qualified < PERCENT_MIN_QUALIFIED) return null;
  return Math.max(1, Math.ceil((position / qualified) * 100));
}

/**
 * R4: 0-based [start, end) slice of the 25 Captains above and below the own
 * row (position is 1-based). Null when the Captain is unplaced.
 */
export function windowAround(
  position: number | null,
  total: number,
  span = LADDER_WINDOW,
): { start: number; end: number } | null {
  if (!position || position < 1 || position > total) return null;
  const index = position - 1;
  return {
    start: Math.max(0, index - span),
    end: Math.min(total, index + span + 1),
  };
}

export type StatEntry = {
  userId: string;
  value: number;
  /** When the value was set (R17 tie-break; earlier wins). */
  at: number;
};

/** R17: value descending, earlier timestamp first, then id. */
export function compareStat(a: StatEntry, b: StatEntry): number {
  if (b.value !== a.value) return b.value - a.value;
  if (a.at !== b.at) return a.at - b.at;
  return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
}

export type StatRow = {
  createdAt: number;
  driftScore: number;
  longestDriftTime: number;
  win: boolean;
  /** BF29: a finished draw keeps the run (neither adds nor resets). */
  draw?: boolean;
};

export type StatValues = {
  high_score: StatEntry['value'];
  high_score_at: number;
  longest_drift: number;
  longest_drift_at: number;
  win_streak: number;
  win_streak_at: number;
};

/**
 * R15 values from one Captain's ranked rows of a mode, oldest first: best
 * match drift points, longest drift (s, 1 decimal) and longest win run, each
 * with the time it was first reached. Win run (BF29, Achievements R7 and
 * Player Statistics): a win adds 1, a draw keeps the run, a loss or a quit
 * resets it.
 */
export function statValues(oldestFirst: readonly StatRow[]): StatValues {
  const out: StatValues = {
    high_score: 0,
    high_score_at: 0,
    longest_drift: 0,
    longest_drift_at: 0,
    win_streak: 0,
    win_streak_at: 0,
  };
  let run = 0;
  for (const row of oldestFirst) {
    if (row.driftScore > out.high_score) {
      out.high_score = row.driftScore;
      out.high_score_at = row.createdAt;
    }
    const drift = Math.round((row.longestDriftTime ?? 0) * 10) / 10;
    if (drift > out.longest_drift) {
      out.longest_drift = drift;
      out.longest_drift_at = row.createdAt;
    }
    if (row.draw) continue;
    run = row.win ? run + 1 : 0;
    if (run > out.win_streak) {
      out.win_streak = run;
      out.win_streak_at = row.createdAt;
    }
  }
  return out;
}

/** R8: Captains looked up per database query while searching a board, best placed first. */
export const SEARCH_CHUNK = 2000;

/**
 * R8: the place (0-based) of the best placed Captain the search matches, else -1. `find` answers which of the given
 * board ids match the text; the board is asked best placed first, a chunk at a time, and stops at the first chunk
 * with a match, so every Captain on the board can be found (a capped name lookup over all users could miss them).
 */
export async function firstMatch(
  order: readonly { userId: string }[],
  find: (ids: string[]) => Promise<Iterable<string>>,
  chunk = SEARCH_CHUNK,
): Promise<number> {
  const size = Math.max(1, Math.floor(chunk));
  for (let from = 0; from < order.length; from += size) {
    const part = order.slice(from, from + size);
    const hits = new Set(await find(part.map((p) => p.userId)));
    if (hits.size === 0) continue;
    const at = part.findIndex((p) => hits.has(p.userId));
    if (at >= 0) return from + at;
  }
  return -1;
}

/** Case-insensitive name or exact Player ID match for R8 search. */
export function matchesSearch(
  query: string,
  name: string | null | undefined,
  playerId: string | null | undefined,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  if (playerId && playerId === query.trim()) return true;
  return !!name && name.toLowerCase().includes(q);
}

/**
 * ADM-50: RXP needed to reach each rank, from the live rank ladder (Salik
 * first). Same sum as the client rank view: max(1, sub-tiers) x XP per
 * sub-tier of every rank below. Salik (0) is left out.
 */
export function rankThresholds(
  ladder: readonly {
    rank: number;
    subTierCount: number;
    xpPerSubTier: number;
  }[],
): { rank: number; rxp: number }[] {
  const out: { rank: number; rxp: number }[] = [];
  let sum = 0;
  for (const tier of [...ladder].sort((a, b) => b.rank - a.rank)) {
    if (sum > 0) out.push({ rank: tier.rank, rxp: sum });
    sum += Math.max(1, tier.subTierCount) * tier.xpPerSubTier;
  }
  return out;
}
