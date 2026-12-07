import { WalletSource } from './types/wallet.type';

/**
 * M22 ECO-02 Weekly Income (Tycoon Economy R7, Income Portfolio): RC earned by
 * playing, by player-facing source, week over week. Weeks are Asia/Riyadh
 * Monday–Sunday (the payday reset, NT-033). Read only: built from the ledger.
 */

/**
 * Player-facing income sources, in the board's order (ECO-02a). Live Events
 * (event login days + event rewards; Ashish M22 Q2) is the 7th row, listed
 * only in weeks with event RC.
 */
export const INCOME_SOURCES = [
  'race_income',
  'contracts',
  'daily_bonus',
  'challenge_prizes',
  'milestone_rewards',
  'tournament_prizes',
  'live_events',
] as const;
export type IncomeSource = (typeof INCOME_SOURCES)[number];

/**
 * Ledger source → income source. Only RC earned by playing (the Fortune set,
 * Tycoon #8): refunds and admin corrections are not income. Legacy `reward`
 * rows predate the split and are left out of the by-source view.
 * Live Event RC has its own row, never Daily Bonus (Ashish M22 Q2).
 */
export const INCOME_SOURCE_BY_WALLET_SOURCE: Readonly<
  Partial<Record<WalletSource, IncomeSource>>
> = {
  [WalletSource.MATCH]: 'race_income',
  [WalletSource.MISSION]: 'contracts',
  [WalletSource.DAILY_BONUS]: 'daily_bonus',
  [WalletSource.LIVE_EVENT]: 'live_events',
  [WalletSource.CLUB_CHALLENGE]: 'challenge_prizes',
  [WalletSource.MILESTONE]: 'milestone_rewards',
  [WalletSource.CUP]: 'tournament_prizes',
};

export const INCOME_WALLET_SOURCES: readonly WalletSource[] = Object.keys(
  INCOME_SOURCE_BY_WALLET_SOURCE,
) as WalletSource[];

/** Weeks shown on the "Last 4 weeks" bars (this week included). */
export const WEEKS_SHOWN = 4;

/** One aggregated ledger row: RC credited on a Riyadh day from one source. */
export interface IncomeDayRow {
  /** Riyadh day key `YYYY-MM-DD`. */
  day: string;
  source: WalletSource | string;
  rc: number;
}

export interface WeeklyIncomeSourceView {
  id: IncomeSource;
  /** RC this week (so far). */
  rc: number;
  /** RC last week; null in the first week. */
  last_rc: number | null;
  /** rc − last_rc; null in the first week. */
  change: number | null;
  /** Share of this week's total, whole percent (0 when the week is empty). */
  share_pct: number;
}

export interface WeeklyIncomeView {
  /** Monday of this week (Riyadh), `YYYY-MM-DD`. */
  week_key: string;
  /** Next Monday payday (Riyadh 00:00) as an ISO instant. */
  next_payday_at: string;
  /** The account started this week: no full week to compare yet (ECO-02b). */
  first_week: boolean;
  this_week: {
    total: number;
    /** Riyadh days counted so far this week (1–7; fewer in the first week). */
    days: number;
    /** floor(total ÷ days). */
    avg_per_day: number;
  };
  /** Null in the first week. */
  last_week: { total: number } | null;
  /** This week vs last week; null in the first week or when last week is 0. */
  change: { rc: number; pct: number } | null;
  /** Board order; `live_events` only when this week has event RC. */
  sources: WeeklyIncomeSourceView[];
  /** Oldest → newest; the last entry is this week. Weeks before the account are omitted. */
  weeks: { week_key: string; total: number }[];
  /**
   * ECO-02c payday dot (Tycoon R22, NT-033 moment): a new statement is ready
   * at the Monday reset (last week earned ≥ 1 RC) and the Captain has not
   * opened it (ECO-02a) yet. Maulik §47.
   */
  payday_unread: boolean;
}

/** The payday dot: last week paid ≥ 1 RC and this week's statement is not opened yet. */
export function paydayUnread(
  lastWeekTotal: number | null,
  seenWeek: string | null,
  weekKey: string,
): boolean {
  return (lastWeekTotal ?? 0) >= 1 && seenWeek !== weekKey;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDay(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fmtDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Monday of the week containing a Riyadh day key. */
export function weekKeyOfDay(day: string): string {
  const ms = parseDay(day);
  const dow = (new Date(ms).getUTCDay() + 6) % 7;
  return fmtDay(ms - dow * DAY_MS);
}

export function addDaysToKey(day: string, days: number): string {
  return fmtDay(parseDay(day) + days * DAY_MS);
}

/** Whole days from one Riyadh day key to another (ECO-02 window, ECO-04 rate history). */
export function daysBetweenKeys(fromDay: string, toDay: string): number {
  return Math.round((parseDay(toDay) - parseDay(fromDay)) / DAY_MS);
}

/**
 * Builds the statement from the day rows.
 * @param today Riyadh day key of "now".
 * @param joinedDay Riyadh day key the account was created.
 * @param nextPaydayAt next Monday 00:00 Riyadh.
 */
export function buildWeeklyIncome(
  rows: readonly IncomeDayRow[],
  today: string,
  joinedDay: string,
  nextPaydayAt: Date,
  seenWeek: string | null = null,
): WeeklyIncomeView {
  const thisWeek = weekKeyOfDay(today);
  const lastWeek = addDaysToKey(thisWeek, -7);
  const joinedWeek = weekKeyOfDay(joinedDay);
  const firstWeek = joinedWeek >= thisWeek;

  const byWeek = new Map<string, number>();
  const bySource = (week: string) => {
    const m = new Map<IncomeSource, number>();
    for (const r of rows) {
      const id = INCOME_SOURCE_BY_WALLET_SOURCE[r.source as WalletSource];
      if (!id || weekKeyOfDay(r.day) !== week) continue;
      m.set(id, (m.get(id) ?? 0) + r.rc);
    }
    return m;
  };
  for (const r of rows) {
    if (!INCOME_SOURCE_BY_WALLET_SOURCE[r.source as WalletSource]) continue;
    const wk = weekKeyOfDay(r.day);
    byWeek.set(wk, (byWeek.get(wk) ?? 0) + r.rc);
  }

  const now = bySource(thisWeek);
  const last = firstWeek ? null : bySource(lastWeek);
  const total = byWeek.get(thisWeek) ?? 0;
  const lastTotal = firstWeek ? null : (byWeek.get(lastWeek) ?? 0);

  const countFrom = joinedDay > thisWeek ? joinedDay : thisWeek;
  const days = Math.min(7, Math.max(1, daysBetweenKeys(countFrom, today) + 1));

  const sources: WeeklyIncomeSourceView[] = INCOME_SOURCES.filter(
    (id) => id !== 'live_events' || (now.get(id) ?? 0) > 0,
  ).map((id) => {
    const rc = now.get(id) ?? 0;
    const lastRc = last ? (last.get(id) ?? 0) : null;
    return {
      id,
      rc,
      last_rc: lastRc,
      change: lastRc === null ? null : rc - lastRc,
      share_pct: total > 0 ? Math.round((rc / total) * 100) : 0,
    };
  });

  const weeks: { week_key: string; total: number }[] = [];
  for (let i = WEEKS_SHOWN - 1; i >= 0; i--) {
    const wk = addDaysToKey(thisWeek, -7 * i);
    if (wk < joinedWeek) continue;
    weeks.push({ week_key: wk, total: byWeek.get(wk) ?? 0 });
  }

  return {
    week_key: thisWeek,
    next_payday_at: nextPaydayAt.toISOString(),
    first_week: firstWeek,
    this_week: { total, days, avg_per_day: Math.floor(total / days) },
    last_week: lastTotal === null ? null : { total: lastTotal },
    change:
      lastTotal === null || lastTotal === 0
        ? null
        : {
            rc: total - lastTotal,
            pct: Math.round(((total - lastTotal) / lastTotal) * 100),
          },
    sources,
    weeks,
    payday_unread: paydayUnread(lastTotal, seenWeek, thisWeek),
  };
}
