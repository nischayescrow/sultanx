import { Season } from '../season/schemas/season.schema';
import { MissionProgressStatus, MissionType } from './types/mission.type';

export interface SeasonMissionWindow {
  currentDay: number;
  currentWeek: number;
}

/** Fixed calendar for mission day/week (not stored on Season). */
const WEEK_DURATION_DAYS = 7;
/** A pass's mission board: 28 days, 4 weeks (Mission Machine R17). */
const PASS_BOARD_DAYS = 28;
const PASS_BOARD_WEEKS = 4;
const DAY_MS = 86_400_000;

/** Riyadh is UTC+3 all year (no DST). */
const RIYADH_OFFSET_MS = 3 * 3_600_000;

/** Calendar date (y, m, d) of `date` in Asia/Riyadh. */
function riyadhDate(date: Date): { y: number; m: number; d: number } {
  const local = new Date(new Date(date).getTime() + RIYADH_OFFSET_MS);
  return {
    y: local.getUTCFullYear(),
    m: local.getUTCMonth(),
    d: local.getUTCDate(),
  };
}

/** The instant a Riyadh calendar day (as UTC-midnight ms) starts. */
const riyadhMidnight = (dayMs: number) => new Date(dayMs - RIYADH_OFFSET_MS);

/**
 * The pass month holding `now` (Riyadh calendar): pass k starts on the
 * season start day k months on (a season starts on the 1st, so pass k is
 * calendar month k). Day 1 = the pass's first day.
 */
function passMonthAt(
  season: Pick<Season, 'startDate'>,
  now: Date,
): { index: number; startMs: number; nextStartMs: number; day: number } {
  const s = riyadhDate(new Date(season.startDate));
  const t = riyadhDate(now);
  const todayMs = Date.UTC(t.y, t.m, t.d);
  const startOf = (k: number) => Date.UTC(s.y, s.m + k, s.d);
  let index = Math.max(0, (t.y - s.y) * 12 + (t.m - s.m));
  while (index > 0 && startOf(index) > todayMs) index -= 1;
  const startMs = startOf(index);
  const day = Math.max(1, Math.floor((todayMs - startMs) / DAY_MS) + 1);
  return { index, startMs, nextStartMs: startOf(index + 1), day };
}

/**
 * Season mission day/week (1-based) on the server clock (Asia/Riyadh,
 * Mission Machine R18): the catalog day / week of today's board.
 *
 * BF53 · QA TC-290 (R17): a pass runs one calendar month; its 28-day board
 * starts on day 1 and days 29–31 repeat the week-4 board (day 29 → 22). A
 * season holds `totalWeeks / 4` passes: pass 2 (BP2) is catalog days 29–56,
 * weeks 5–8. The day used to stop at `totalWeeks × 7`, so a season running
 * past its last board day kept that day's missions for good; a season longer
 * than its boards now runs them again month by month.
 */
export function computeSeasonMissionWindow(
  season: Pick<Season, 'startDate' | 'totalWeeks'>,
  now: Date = new Date(),
): SeasonMissionWindow {
  const totalWeeks = Math.max(1, season.totalWeeks ?? 8);
  const passes = Math.max(1, Math.floor(totalWeeks / PASS_BOARD_WEEKS));
  const month = passMonthAt(season, now);
  const pass = month.index % passes;
  const boardDay =
    month.day > PASS_BOARD_DAYS ? month.day - WEEK_DURATION_DAYS : month.day;
  return {
    currentDay: pass * PASS_BOARD_DAYS + boardDay,
    currentWeek:
      pass * PASS_BOARD_WEEKS + Math.ceil(boardDay / WEEK_DURATION_DAYS),
  };
}

/**
 * M14 (PRG-12 'NEW MISSIONS IN …'): next daily reset (Riyadh midnight) and
 * the end of the current mission week (pass day 1 + 7 × week, Riyadh; week 4
 * runs to the end of the pass month, R17).
 */
export function nextMissionResets(
  season: Pick<Season, 'startDate' | 'totalWeeks'>,
  now: Date = new Date(),
): { daily: Date; weekly: Date } {
  const today = riyadhDate(now);
  const daily = riyadhMidnight(Date.UTC(today.y, today.m, today.d + 1));
  const month = passMonthAt(season, now);
  const boardDay =
    month.day > PASS_BOARD_DAYS ? month.day - WEEK_DURATION_DAYS : month.day;
  const boardWeek = Math.ceil(boardDay / WEEK_DURATION_DAYS);
  const weekly = riyadhMidnight(
    boardWeek < PASS_BOARD_WEEKS
      ? month.startMs + boardWeek * WEEK_DURATION_DAYS * DAY_MS
      : month.nextStartMs,
  );
  return { daily, weekly: weekly < daily ? daily : weekly };
}

/** A board day / week holds 2 daily and 6 weekly missions (Mission Machine KP1). */
export const BOARD_SLOTS = { daily: 2, weekly: 6 } as const;

/**
 * BF53 · QA TC-268 / TC-908: today's board never shows more missions than its
 * slots (KP1: 28 × 2 daily, 4 × 6 weekly per pass). Catalog rows past a
 * day's or week's slots (a catalog error) are left off the board, its
 * progress and its rewards; the lowest mission ids keep the slots. Rows
 * outside today's window are kept as they are.
 */
export function capBoardWindow<
  M extends {
    missionId: number;
    type: MissionType;
    day?: number | null;
    week?: number | null;
  },
>(
  catalog: readonly M[],
  currentDay: number,
  currentWeek: number,
): { kept: M[]; dropped: M[] } {
  const inWindow = (m: M) =>
    m.type === MissionType.DAILY
      ? m.day === currentDay
      : m.type === MissionType.WEEKLY && m.week === currentWeek;
  const over = new Set<M>();
  for (const [type, slots] of [
    [MissionType.DAILY, BOARD_SLOTS.daily],
    [MissionType.WEEKLY, BOARD_SLOTS.weekly],
  ] as const) {
    catalog
      .filter((m) => m.type === type && inWindow(m))
      .sort((a, b) => a.missionId - b.missionId)
      .slice(slots)
      .forEach((m) => over.add(m));
  }
  return {
    kept: catalog.filter((m) => !over.has(m)),
    dropped: catalog.filter((m) => over.has(m)),
  };
}

/**
 * Status to store for one mission after a day/week sync.
 * Null means this row must be left untouched.
 * COMPLETED and CLAIMED stay as they are while the mission is in the window.
 * An expired or locked row that re-enters the window becomes COMPLETED when
 * its count is already at the target, otherwise ACTIVE.
 */
export function nextMissionWindowStatus(args: {
  status: MissionProgressStatus;
  count: number;
  target: number;
  inWindow: boolean;
}): MissionProgressStatus | null {
  const { status, count, target, inWindow } = args;
  if (status === MissionProgressStatus.CLAIMED) {
    return null;
  }

  if (inWindow) {
    if (status === MissionProgressStatus.COMPLETED) {
      return null;
    }
    if (
      status === MissionProgressStatus.LOCKED ||
      status === MissionProgressStatus.EXPIRED
    ) {
      if (count >= target) {
        return MissionProgressStatus.COMPLETED;
      }
      return MissionProgressStatus.ACTIVE;
    }
    return null;
  }

  if (
    status === MissionProgressStatus.ACTIVE ||
    status === MissionProgressStatus.COMPLETED
  ) {
    return MissionProgressStatus.EXPIRED;
  }
  return null;
}

/** Statuses a window write may replace. CLAIMED is never included. */
export function windowStatusGuard(
  next: MissionProgressStatus,
): MissionProgressStatus[] {
  if (next === MissionProgressStatus.COMPLETED) {
    return [
      MissionProgressStatus.ACTIVE,
      MissionProgressStatus.LOCKED,
      MissionProgressStatus.EXPIRED,
    ];
  }
  if (next === MissionProgressStatus.ACTIVE) {
    return [MissionProgressStatus.LOCKED, MissionProgressStatus.EXPIRED];
  }
  return [MissionProgressStatus.ACTIVE, MissionProgressStatus.COMPLETED];
}
