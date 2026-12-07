import type { MissionRcTable } from '../config/keys/economy.schema';
import {
  MissionDifficulty,
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
} from './types/mission.type';

/**
 * Mission Machine board rules (GDD 2026-10-24, MF5). Pure functions: the
 * board seed and the BPXP editor (M23 / ADM-48) validate with them, the
 * mission RC grant reads `missionRc`.
 */

/** R8: weekly difficulty follows effort. */
export const WEEKLY_DIFFICULTY_BY_TASK: Readonly<
  Record<MissionTaskType, MissionDifficulty>
> = {
  [MissionTaskType.SR1]: MissionDifficulty.MEDIUM,
  [MissionTaskType.SR2]: MissionDifficulty.MEDIUM,
  [MissionTaskType.SR3]: MissionDifficulty.EASY,
  [MissionTaskType.SR4]: MissionDifficulty.EASY,
  [MissionTaskType.SR5]: MissionDifficulty.HARD,
  [MissionTaskType.SR6]: MissionDifficulty.HARD,
};

/** R5: Elimination SR5 counts a finish in the top 2 (a win in 5 is too rare). */
export const SR5_ELIMINATION_TOP_N = 2;

/** R5: SR5 Match Result modes (Royal Chase / DHC Mini join when live, R7). */
export const SR5_MODES: ReadonlySet<MissionMode> = new Set([
  MissionMode.DRIFT_DUEL,
  MissionMode.ELIMINATION,
]);

/** R6: SR6 Win Streak is Drift Duel only. */
export const SR6_MODES: ReadonlySet<MissionMode> = new Set([
  MissionMode.DRIFT_DUEL,
]);

/**
 * Highest daily SR6 win-streak target (hand-off 2026-10-24 "daily max streak
 * 3"; GDD 2026-10-26: D24-S2 / D52-S2 = 3). Weekly streaks go up to 5.
 */
export const DAILY_SR6_MAX_TARGET = 3;

/** BPXP a pass needs for its last tier: 30 tiers × 170 BPXP (Battle Pass Rules #3, BF30; ADM-48 check). */
export const BPXP_FOR_LAST_TIER = 5_100;

/** Per pass: 4 weekly boards × 6 + 28 days × 2 (Overview #1). */
export const MISSIONS_PER_PASS = { weekly: 24, daily: 56 } as const;

/** BPXP provisioned per pass (Overview #2): 3,250 weekly + 3,250 daily. */
export const BPXP_PER_PASS = { weekly: 3_250, daily: 3_250 } as const;

/** Day 1–7 within its week (days 1–28 per pass, R17; BP2 runs on from day 29). */
export function dayOfWeek(day: number): number {
  return ((day - 1) % 7) + 1;
}

/** R9: daily days 1–2 Easy · 3–5 Medium · 6–7 Hard; both slots share the tier. */
export function dailyDifficultyForDay(day: number): MissionDifficulty {
  const d = dayOfWeek(day);
  if (d <= 2) return MissionDifficulty.EASY;
  if (d <= 5) return MissionDifficulty.MEDIUM;
  return MissionDifficulty.HARD;
}

export type MissionBoardRow = {
  id: string;
  type: MissionType;
  week: number | null;
  day: number | null;
  taskType: MissionTaskType;
  mode: MissionMode;
  matchType: MissionMatchType;
  target: number;
  difficulty: MissionDifficulty;
  bpxp?: number;
  /** When set, must equal the RC table value for its cadence and difficulty. */
  rc?: number;
};

/** The difficulty R8/R9 give a mission. */
export function expectedDifficulty(
  row: Pick<MissionBoardRow, 'type' | 'taskType' | 'day'>,
): MissionDifficulty {
  return row.type === MissionType.WEEKLY
    ? WEEKLY_DIFFICULTY_BY_TASK[row.taskType]
    : dailyDifficultyForDay(row.day ?? 1);
}

const DIFFICULTY_KEY = {
  [MissionDifficulty.EASY]: 'easy',
  [MissionDifficulty.MEDIUM]: 'medium',
  [MissionDifficulty.HARD]: 'hard',
} as const;

/** R14: a mission's RC = the admin RC table value for its cadence and difficulty. */
export function missionRc(
  type: MissionType,
  difficulty: MissionDifficulty,
  table: MissionRcTable,
): number {
  const cadence = type === MissionType.WEEKLY ? table.weekly : table.daily;
  return cadence[DIFFICULTY_KEY[difficulty]];
}

/** Analytics EV-010 difficulty code (e/m/h). */
export function difficultyCode(d: MissionDifficulty): 'e' | 'm' | 'h' {
  return DIFFICULTY_KEY[d][0] as 'e' | 'm' | 'h';
}

export type MissionBoardIssue = { id: string; rule: string; message: string };

/**
 * Checks one pass's board against R5, R6, R8–R10 and, when given, the RC
 * table (R14). Returns every issue; an empty list = valid.
 */
export function validateMissionBoard(
  rows: readonly MissionBoardRow[],
  table?: MissionRcTable,
): MissionBoardIssue[] {
  const issues: MissionBoardIssue[] = [];
  const add = (id: string, rule: string, message: string) =>
    issues.push({ id, rule, message });

  for (const row of rows) {
    if (row.type === MissionType.WEEKLY && row.week === null) {
      add(row.id, 'shape', 'a weekly mission needs its week');
    }
    if (row.type === MissionType.DAILY && row.day === null) {
      add(row.id, 'shape', 'a daily mission needs its day');
    }
    const want = expectedDifficulty(row);
    if (row.difficulty !== want) {
      add(
        row.id,
        row.type === MissionType.WEEKLY ? 'R8' : 'R9',
        `${row.taskType} ${row.type.toLowerCase()} difficulty is ${want}, not ${row.difficulty}`,
      );
    }
    if (row.taskType === MissionTaskType.SR5 && !SR5_MODES.has(row.mode)) {
      add(row.id, 'R5', `SR5 Match Result is not a ${row.mode} task`);
    }
    if (row.taskType === MissionTaskType.SR6 && !SR6_MODES.has(row.mode)) {
      add(row.id, 'R6', 'SR6 Win Streak is Drift Duel only');
    }
    if (
      row.taskType === MissionTaskType.SR6 &&
      row.type === MissionType.DAILY &&
      row.target > DAILY_SR6_MAX_TARGET
    ) {
      add(
        row.id,
        'streak',
        `a daily win streak target is at most ${DAILY_SR6_MAX_TARGET}`,
      );
    }
    if (table && row.rc !== undefined) {
      const rc = missionRc(row.type, row.difficulty, table);
      if (row.rc !== rc) {
        add(row.id, 'R14', `RC ${row.rc} ≠ table ${rc}`);
      }
    }
  }

  // R10: the two daily slots of a day never share a task type.
  const byDay = new Map<number, MissionBoardRow[]>();
  for (const row of rows) {
    if (row.type !== MissionType.DAILY || row.day === null) continue;
    byDay.set(row.day, [...(byDay.get(row.day) ?? []), row]);
  }
  for (const [day, slots] of byDay) {
    const types = new Set(slots.map((s) => s.taskType));
    if (types.size < slots.length) {
      add(slots[1].id, 'R10', `day ${day}: both slots use the same task type`);
    }
  }

  return issues;
}

/** Week of the pass a row belongs to (weekly: its week; daily: days 1–7 = week 1 …). */
function weekOf(row: MissionBoardRow): number {
  return row.type === MissionType.WEEKLY
    ? (row.week ?? 1)
    : Math.ceil((row.day ?? 1) / 7);
}

const DIFFICULTY_RANK = {
  [MissionDifficulty.EASY]: 0,
  [MissionDifficulty.MEDIUM]: 1,
  [MissionDifficulty.HARD]: 2,
} as const;

/**
 * R13: BPXP rises with difficulty and week by week (RC stays flat). Within a
 * week and cadence, every Easy < every Medium < every Hard; for one cadence
 * and difficulty, a later week never pays less than an earlier one.
 */
export function bpxpRampIssues(
  rows: readonly MissionBoardRow[],
): MissionBoardIssue[] {
  const issues: MissionBoardIssue[] = [];
  for (const type of [MissionType.DAILY, MissionType.WEEKLY]) {
    const list = rows.filter((r) => r.type === type && r.bpxp !== undefined);
    const weeks = [...new Set(list.map(weekOf))].sort((a, b) => a - b);
    const range = (week: number, d: MissionDifficulty) => {
      const xp = list
        .filter((r) => weekOf(r) === week && r.difficulty === d)
        .map((r) => r.bpxp!);
      return xp.length ? { min: Math.min(...xp), max: Math.max(...xp) } : null;
    };
    for (const week of weeks) {
      const ds = Object.values(MissionDifficulty).sort(
        (a, b) => DIFFICULTY_RANK[a] - DIFFICULTY_RANK[b],
      );
      for (let i = 1; i < ds.length; i++) {
        const lo = range(week, ds[i - 1]);
        const hi = range(week, ds[i]);
        if (lo && hi && hi.min <= lo.max) {
          const row = list.find(
            (r) => weekOf(r) === week && r.difficulty === ds[i],
          )!;
          issues.push({
            id: row.id,
            rule: 'R13',
            message: `week ${week} ${type.toLowerCase()}: ${ds[i]} BPXP must be above ${ds[i - 1]}`,
          });
        }
      }
    }
    for (const d of Object.values(MissionDifficulty)) {
      for (let i = 1; i < weeks.length; i++) {
        const prev = range(weeks[i - 1], d);
        const cur = range(weeks[i], d);
        if (prev && cur && cur.min < prev.max) {
          const row = list.find(
            (r) => weekOf(r) === weeks[i] && r.difficulty === d,
          )!;
          issues.push({
            id: row.id,
            rule: 'R13',
            message: `${type.toLowerCase()} ${d} BPXP falls from week ${weeks[i - 1]} to week ${weeks[i]}`,
          });
        }
      }
    }
  }
  return issues;
}

export type MissionPassTotals = {
  weekly: { count: number; rc: number; bpxp: number };
  daily: { count: number; rc: number; bpxp: number };
  rc: number;
  bpxp: number;
};

/** RC (from the table) and BPXP totals of one pass (Overview #1–#3). */
export function missionPassTotals(
  rows: readonly MissionBoardRow[],
  table: MissionRcTable,
): MissionPassTotals {
  const sum = (type: MissionType) => {
    const list = rows.filter((r) => r.type === type);
    return {
      count: list.length,
      rc: list.reduce((n, r) => n + missionRc(r.type, r.difficulty, table), 0),
      bpxp: list.reduce((n, r) => n + (r.bpxp ?? 0), 0),
    };
  };
  const weekly = sum(MissionType.WEEKLY);
  const daily = sum(MissionType.DAILY);
  return {
    weekly,
    daily,
    rc: weekly.rc + daily.rc,
    bpxp: weekly.bpxp + daily.bpxp,
  };
}
