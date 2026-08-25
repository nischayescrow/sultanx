export const RANK_DECAY_TIME_ZONE = 'Asia/Riyadh';
const DAY_MS = 86_400_000;

export type InactivityDecayInput = {
  now: Date;
  lastRankedMatchAt: Date | null;
  lastDecayAt: Date | null;
  createdAt?: Date | null;
  rankXp: number;
  graceDays: number;
  xpPerDay: number;
  floorXp: number;
  timeZone?: string;
};

export type InactivityDecayResult = {
  daysDue: number;
  xpDelta: number;
  nextLastDecayAt: Date;
};

/** Calendar-day difference in `timeZone` (to → from). */
export function calendarDaysBetween(
  from: Date,
  to: Date,
  timeZone: string = RANK_DECAY_TIME_ZONE,
): number {
  const ymd = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  const [fy, fm, fd] = ymd(from).split('-').map(Number);
  const [ty, tm, td] = ymd(to).split('-').map(Number);
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS,
  );
}

/**
 * Days of Sultan X inactivity decay due now.
 * Does not demote and never goes below floorXp.
 */
export function computeInactivityDecay(
  input: InactivityDecayInput,
): InactivityDecayResult | null {
  const timeZone = input.timeZone ?? RANK_DECAY_TIME_ZONE;
  const inactiveSince = input.lastRankedMatchAt ?? input.createdAt ?? null;
  if (!inactiveSince) return null;

  const idleDays = calendarDaysBetween(inactiveSince, input.now, timeZone);
  const overdueDays = idleDays - input.graceDays;
  if (overdueDays < 1) return null;

  let alreadyApplied = 0;
  if (input.lastDecayAt) {
    alreadyApplied = Math.max(
      0,
      calendarDaysBetween(inactiveSince, input.lastDecayAt, timeZone) -
        input.graceDays,
    );
  }
  const daysDue = overdueDays - alreadyApplied;
  if (daysDue < 1) return null;

  const maxLoss = Math.max(0, input.rankXp - input.floorXp);
  if (maxLoss <= 0) return null;

  const xpDelta = -Math.min(daysDue * input.xpPerDay, maxLoss);
  if (xpDelta === 0) return null;

  return {
    daysDue,
    xpDelta,
    nextLastDecayAt: input.now,
  };
}
