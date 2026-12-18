import type { ProfileMatchRow } from '../match-player-data/types/match-player-data.types';
import { DoNotFinishReason } from '../match-player-data/schemas/match-players-data.schema';
import type {
  ProfileHistoryRow,
  ProfileStatsMode,
  ProfileStatsView,
} from './types/profile.types';

/** Match History keeps the last 50 matches per player (Stats & History #6). */
export const HISTORY_LIMIT = 50;

/** Finish positions shown on the Elimination tab (1st shown as WIN). */
export const ELIMINATION_PLAYERS = 5;

const finished = (row: ProfileMatchRow) =>
  Number(row.dnfReason ?? 0) === Number(DoNotFinishReason.NONE);

/** A win is 1st place in a finished match (Drift Duel WIN, Elimination 1st). */
export const isWin = (row: ProfileMatchRow) =>
  finished(row) && row.position === 1;

const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

/** A finished draw (Drift Duel tie, Elimination R17): neither a win nor a loss for the streak. */
const isDraw = (row: ProfileMatchRow) => finished(row) && row.isDraw === true;

/**
 * Current win streak from the newest match back (Player Statistics, Ashish
 * §54 #5, BF28): a win adds 1; a draw keeps it (adds nothing, does not end
 * it); a loss or a quit ends it.
 */
export function currentStreak(newestFirst: ProfileMatchRow[]): number {
  let streak = 0;
  for (const row of newestFirst) {
    if (isDraw(row)) continue;
    if (!isWin(row)) break;
    streak += 1;
  }
  return streak;
}

/** Longest run of wins over every match of the mode (All-Time only); a draw keeps the run. */
export function bestStreak(newestFirst: ProfileMatchRow[]): number {
  let best = 0;
  let run = 0;
  for (let i = newestFirst.length - 1; i >= 0; i -= 1) {
    const row = newestFirst[i];
    if (isDraw(row)) continue;
    run = isWin(row) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/**
 * Statistics for one ranked mode (Stats & History > Statistics).
 * `period` = the selected season's matches (or all of them for All-Time);
 * `all` = every match of the mode, for the live and all-time streaks.
 * Matches and wins count quits as played, non-won matches; positions count
 * finished matches only; no loss count is returned (Stats & History #3).
 * A match that staff voided after it was paid counts nowhere (Anti-Cheat #12,
 * BF69).
 */
export function computeModeStats(
  mode: ProfileStatsMode,
  season: number | null,
  periodRows: ProfileMatchRow[],
  allRows: ProfileMatchRow[],
): ProfileStatsView {
  const period = periodRows.filter((row) => !row.voided);
  const all = allRows.filter((row) => !row.voided);
  const matches = period.length;
  // Player Statistics (BF28): a Drift Duel draw is a match, not a win (Wins,
  // Win Rate). An Elimination draw (R17) is a shared 1st-place finish.
  const wins = period.filter(
    (row) => isWin(row) && !(mode === 'duel' && row.isDraw === true),
  ).length;
  const done = period.filter(finished);

  let positions: ProfileStatsView['positions'] = null;
  let top3Rate: number | null = null;
  if (mode === 'elimination') {
    positions = Array.from({ length: ELIMINATION_PLAYERS }, (_, i) => ({
      position: i + 1,
      count: done.filter((row) => row.position === i + 1).length,
    }));
    const placed = positions.reduce((sum, p) => sum + p.count, 0);
    const top3 = positions.slice(0, 3).reduce((sum, p) => sum + p.count, 0);
    top3Rate = percent(top3, placed);
  }

  const longest = period.reduce(
    (max, row) => Math.max(max, row.longestDriftTime ?? 0),
    0,
  );

  return {
    mode,
    season,
    matches,
    wins,
    win_rate: percent(wins, matches),
    top3_rate: top3Rate,
    positions,
    streak_current: currentStreak(all),
    streak_best: bestStreak(all),
    high_score: period.reduce(
      (max, row) => Math.max(max, row.driftScore ?? 0),
      0,
    ),
    longest_drift_s: Math.round(longest * 10) / 10,
  };
}

/** A stored number as a whole number; null when it is not a number. */
function whole(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : null;
}

/** ISO time of a stored date; null when missing or invalid. */
function isoOrNull(v: unknown): string | null {
  if (v == null) return null;
  const at = new Date(v as string | number | Date);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/**
 * One Match History row (Stats & History > Match History, rules #8–9).
 * Ranked rows carry the signed RXP and the RC earned; Custom Room rows are
 * FRIENDLY (no RXP/RC); a quit or disconnect is 'Match Abandoned' with the RXP
 * penalty only. A Drift Duel draw carries `draw: true` (BF71); an Elimination
 * draw (R17) stays the shared 1st place.
 */
export function toHistoryRow(
  mode: 'duel' | 'elimination',
  row: ProfileMatchRow,
  friendly: boolean,
): ProfileHistoryRow {
  // BF53 · QA TC-163: one odd row (no date, a number stored as text or a
  // float) never fails the whole list; the client reads whole numbers.
  const startedAt = isoOrNull(row.createdAt ?? row.updatedAt);
  if (!finished(row)) {
    return {
      match_id: row.matchId,
      started_at: startedAt,
      result: 'abandoned',
      draw: false,
      voided: row.voided === true,
      position: null,
      players: null,
      last_place: false,
      drift_pts: null,
      longest_s: null,
      peak_speed: null,
      rxp: friendly ? null : whole(row.rankXP),
      rc: null,
      friendly,
      session_min: null,
    };
  }

  const players = mode === 'duel' ? 2 : ELIMINATION_PLAYERS;
  const win = row.position === 1;
  return {
    match_id: row.matchId,
    started_at: startedAt,
    result: win ? 'win' : mode === 'duel' ? 'loss' : 'place',
    draw: mode === 'duel' && isDraw(row),
    voided: row.voided === true,
    position: row.position,
    players,
    last_place: !win && row.position >= players,
    drift_pts: whole(row.driftScore) ?? 0,
    longest_s: whole(row.longestDriftTime) ?? 0,
    peak_speed: whole(row.topSpeed) ?? 0,
    rxp: friendly ? null : whole(row.rankXP),
    rc: friendly ? null : whole(row.coins),
    friendly,
    session_min: null,
  };
}

/**
 * Drift Club session summaries (Match History rule #5): every row of one club
 * match is one session. Points and RC add up; longest drift and peak speed are
 * the session best; no RXP (unranked). Newest session first.
 */
export function toClubSessions(
  newestFirst: ProfileMatchRow[],
  friendly: boolean,
): ProfileHistoryRow[] {
  const sessions = new Map<string, ProfileMatchRow[]>();
  for (const row of newestFirst) {
    const list = sessions.get(row.matchId) ?? [];
    list.push(row);
    sessions.set(row.matchId, list);
  }

  return [...sessions.entries()].slice(0, HISTORY_LIMIT).map(([id, rows]) => {
    const start = Math.min(...rows.map((r) => new Date(r.createdAt).getTime()));
    const end = Math.max(
      ...rows.map((r) => new Date(r.updatedAt ?? r.createdAt).getTime()),
    );
    return {
      match_id: id,
      started_at: new Date(start).toISOString(),
      result: 'session',
      draw: false,
      voided: rows.some((r) => r.voided === true),
      position: null,
      players: null,
      last_place: false,
      drift_pts: Math.round(rows.reduce((sum, r) => sum + r.driftScore, 0)),
      longest_s: Math.round(Math.max(...rows.map((r) => r.longestDriftTime))),
      peak_speed: Math.round(Math.max(...rows.map((r) => r.topSpeed))),
      rxp: null,
      rc: friendly
        ? null
        : Math.round(rows.reduce((sum, r) => sum + r.coins, 0)),
      friendly,
      session_min: Math.max(1, Math.round((end - start) / 60000)),
    };
  });
}
