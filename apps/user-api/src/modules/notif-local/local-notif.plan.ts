import type { NotifGuardrails } from '@/modules/config/keys/notif-guardrails.schema';
import { fillVars, findNt, priorityBand } from '@/modules/notif/notif.catalog';
import {
  addDays,
  decide,
  localClock,
  localInstant,
  type RecentPush,
} from '@/modules/notif/notif-policy';
import {
  type CategoryFlags,
  NotifCategory,
  SuppressReason,
} from '@/modules/notif/types/notif.types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** NT-001 (Daily Reward unclaimed), NT-002 (Daily Contracts reset). */
export const NT_DAILY_REWARD = 'NT-001';
export const NT_CONTRACTS = 'NT-002';
/** BF25: NT-003 Weekly Contracts expiring (wins over NT-001 on its day). */
export const NT_WEEKLY_CONTRACTS = 'NT-003';

/**
 * Notifications › Experiments EX-02 / EX-03 = AB Testing EX-031 / EX-032
 * (LY-05, AB #19): NT-001 send time (A 20:00 local, B player-typical hour)
 * and NT-001 copy (A plain, B week progress).
 */
export const EX_NT001_TIME = 'EX-031';
export const EX_NT001_COPY = 'EX-032';

/** Fixed GDD values (Notifications › Triggers). */
export const NT001_HOUR = 20;
export const NT002_FALLBACK_HOUR = 18;
/** NT-002: "median of last 14d session starts". */
export const TYPICAL_HOUR_DAYS = 14;
/** NT-001 eligibility: "played within 7d". */
export const NT001_PLAYED_WITHIN_DAYS = 7;
/** NT-002 eligibility: "active 3+ of last 7d". */
export const NT002_ACTIVE_DAYS = 3;
export const NT002_ACTIVE_WINDOW_DAYS = 7;
/** NT-002 exclusion: "any other push sent in last 4h". */
export const NT002_QUIET_AFTER_PUSH_HOURS = 4;
/**
 * Server days planned ahead at once. NT-001 stops 7 days after the last
 * play anyway ("played within 7d"), so a week covers every send a Captain
 * who does not come back can still get.
 */
export const PLAN_HORIZON_DAYS = 7;

/** Catalog variant of the NT-001 "Fallback" row (days without RC). */
export const NT001_FALLBACK_VARIANT = 'C';

/** One server day of the Daily Reward calendar, as the plan needs it. */
export interface PlanDay {
  /** Server day `YYYY-MM-DD` (Asia/Riyadh). */
  dayKey: string;
  /** Calendar day 1 (Monday) … 7. */
  day: number;
  /** The day's reset instant (start) and the next one (NT-001 expiry). */
  startsAt: Date;
  endsAt: Date;
  /** Base RC of the day (Days 1 and 4); 0 on the other days. */
  rc: number;
  /** English reward name for the Fallback copy; null = nothing to give. */
  rewardName: string | null;
  claimed: boolean;
  /** Days of the same Mon–Sun week claimed before this day. */
  claimedBeforeInWeek: number;
}

/** A Captain's arm in an LY-05 test: an arm id, `holdout`, or null (not in the test). */
export type LocalArm = string | null;

export interface LocalPlanInput {
  now: Date;
  zone: string;
  guardrails: NotifGuardrails;
  /** Ramadan dates + SG-14 geo (marketing sends only 19:30–23:30 local). */
  ramadan: boolean;
  /** Kill switch: global + per category (`notif` key). */
  killSwitch: { global_enabled: boolean; categories: CategoryFlags };
  /** SET-07: master push toggle + category toggles. */
  pushEnabled: boolean;
  categories: CategoryFlags;
  /** SG-16 throttled: P1/P2 suppressed. */
  fatigued: boolean;
  /** Session starts of the last 14+ days (play_sessions.startedAt). */
  sessionStarts: Date[];
  /** Last server-seen activity. */
  lastSeenAt: Date | null;
  /** Sent pushes of the last 8 days (caps, slot, dedupe, NT-002 4 h rule). */
  history: RecentPush[];
  /** Today and the next days, oldest first. */
  days: PlanDay[];
  /** Today's daily missions are all done (NT-002 exclusion). */
  dailyMissionsDoneToday: boolean;
  /** EX-031 / EX-032 arm (`holdout` = global holdout while the test runs). */
  timeArm: LocalArm;
  copyArm: LocalArm;
  /**
   * BF25: this week's NT-003 send time when the Captain gets it (server
   * scheduler); NT-001 is skipped on that server day (collision: NT-003
   * wins). Sent NT-003 pushes in `history` count the same way.
   */
  nt003At?: Date | null;
}

export interface LocalPlanEntry {
  nt: string;
  /** Server day the notification belongs to (trigger_ref, dedupe key). */
  dayKey: string;
  fireAt: Date;
  /** Gone at the next daily reset (both NT types). */
  expiresAt: Date;
  category: NotifCategory;
  /** Catalog variant of the copy. */
  variant: string;
  title: string;
  body: string;
  deeplink: string;
  /**
   * False for the global holdout while EX-031 / 032 runs: nothing is shown,
   * but the client still reports it so the holdout is exposed at the same
   * point as the arms (AB #19).
   */
  show: boolean;
  /** NT-001 on a day that pays RC (Days 1 and 4): the EX-032 exposure day. */
  rcDay: boolean;
}

/** Why a candidate day got nothing (unit tests and logs). */
export interface LocalPlanSkip {
  nt: string;
  dayKey: string;
  reason: string;
}

export interface LocalPlan {
  entries: LocalPlanEntry[];
  skipped: LocalPlanSkip[];
}

/**
 * Player-typical play hour (NT-002, EX-031 arm B): the median local hour of
 * the session starts in the 14 days before `now`; null without any.
 * An even count takes the lower middle value.
 * TODO(BF17 Q-Ashish-2): the GDD says "median"; a plain median of hours
 * does not wrap midnight (starts at 23:00 and 01:00 give 12:00).
 */
export function typicalHour(
  starts: readonly Date[],
  now: Date,
  zone: string,
): number | null {
  const since = now.getTime() - TYPICAL_HOUR_DAYS * DAY;
  const hours = starts
    .filter((s) => s.getTime() >= since && s.getTime() <= now.getTime())
    .map((s) => Math.floor(localClock(s, zone).minutes / 60))
    .sort((a, b) => a - b);
  if (hours.length === 0) return null;
  return hours[Math.floor((hours.length - 1) / 2)];
}

/** Distinct local days with a session start in [at − days, at). */
export function activeDays(
  starts: readonly Date[],
  at: Date,
  zone: string,
  days: number,
): number {
  const since = at.getTime() - days * DAY;
  const dates = new Set<string>();
  for (const s of starts) {
    const t = s.getTime();
    if (t >= since && t < at.getTime()) dates.add(localClock(s, zone).date);
  }
  return dates.size;
}

/** The first local `hour`:00 at or after `from` (a reset instant). */
export function firstLocalHourAfter(
  from: Date,
  hour: number,
  zone: string,
): Date {
  const hhmm = `${String(hour).padStart(2, '0')}:00`;
  const { date } = localClock(from, zone);
  const today = localInstant(date, hhmm, zone);
  return today.getTime() >= from.getTime()
    ? today
    : localInstant(addDays(date, 1), hhmm, zone);
}

/**
 * NT-001 copy (Notifications › Copy): RC days (1 and 4) use A, or B "Week
 * progress" for the EX-032 B arm; the other days use the Fallback row.
 */
export function nt001Copy(
  day: PlanDay,
  copyArm: LocalArm,
): { variant: string; title: string; body: string } | null {
  const item = findNt(NT_DAILY_REWARD);
  if (!item) return null;
  const rcDay = day.rc > 0;
  const variant = !rcDay ? NT001_FALLBACK_VARIANT : copyArm === 'B' ? 'B' : 'A';
  const copy = item.variants.find((v) => v.variant === variant);
  if (!copy) return null;
  const vars = {
    day_index: day.day,
    rc_amount: day.rc,
    n: day.claimedBeforeInWeek,
    reward_name: day.rewardName,
  };
  return {
    variant,
    title: fillVars(copy.title, vars),
    body: fillVars(copy.body, vars),
  };
}

/**
 * NT-001 / NT-002 local notifications for the next days (Notifications ›
 * Triggers, Guardrails; Daily Reward rules). The client schedules them at
 * session end and drops them all on the next open, so a plan only has to
 * hold for a Captain who does not come back before they fire.
 */
/** BF25: NT-003 sent (history) or due (`nt003At`) within the server day. */
export function nt003InDay(
  day: Pick<PlanDay, 'startsAt' | 'endsAt'>,
  input: Pick<LocalPlanInput, 'history' | 'nt003At'>,
): boolean {
  const inDay = (at: Date) => at >= day.startsAt && at < day.endsAt;
  if (input.nt003At && inDay(input.nt003At)) return true;
  return input.history.some((h) => h.nt === NT_WEEKLY_CONTRACTS && inDay(h.at));
}

export function planLocal(input: LocalPlanInput): LocalPlan {
  const entries: LocalPlanEntry[] = [];
  const skipped: LocalPlanSkip[] = [];
  const history = [...input.history];
  const skip = (nt: string, dayKey: string, reason: string) =>
    skipped.push({ nt, dayKey, reason });
  const typical = typicalHour(input.sessionStarts, input.now, input.zone);
  const todayKey = input.days[0]?.dayKey ?? null;

  const allowed = (category: NotifCategory) =>
    input.killSwitch.global_enabled &&
    input.killSwitch.categories[category] &&
    input.pushEnabled &&
    input.categories[category];

  /**
   * Guardrails at the fire time, as the send service applies them: caps and
   * the 4-hour slot against what is already sent or planned, quiet hours
   * (NT-001: excluded; NT-002: shifted when the day has not reset yet), the
   * Ramadan window (shifted the same way), dedupe.
   */
  const guard = (
    nt: string,
    fireAt: Date,
    expiresAt: Date,
    shiftQuiet: boolean,
  ): { at: Date | null; reason: string | null } => {
    let at = fireAt;
    for (let pass = 0; pass < 3; pass++) {
      const d = decide({
        now: at,
        zone: input.zone,
        nt,
        daily: true,
        capExempt: false,
        priorityBand: priorityBand(nt),
        category: findNt(nt)!.category,
        guardrails: input.guardrails,
        history: history.filter((h) => h.at.getTime() < at.getTime()),
        fatigued: input.fatigued,
        overlapWeek: false,
        ramadan: input.ramadan,
      });
      if (!d.reason) return { at, reason: null };
      const shiftable =
        d.reason === SuppressReason.RAMADAN ||
        (d.reason === SuppressReason.QUIET && shiftQuiet);
      if (!shiftable || !d.deferUntil || d.deferUntil >= expiresAt) {
        return { at: null, reason: d.reason };
      }
      at = d.deferUntil;
    }
    return { at: null, reason: 'window' };
  };

  // Both types land in one time-ordered list, so the caps and the slot see
  // the earlier planned sends.
  type Candidate = {
    nt: string;
    day: PlanDay;
    fireAt: Date;
  };
  const candidates: Candidate[] = [];
  for (const day of input.days) {
    // NT-001: 20:00 local (A), or the typical hour for EX-031 arm B
    // (TODO(BF17 Q-Ashish-1): no history → 20:00, the A time).
    const hour =
      input.timeArm === 'B' && typical !== null ? typical : NT001_HOUR;
    candidates.push({
      nt: NT_DAILY_REWARD,
      day,
      fireAt: firstLocalHourAfter(day.startsAt, hour, input.zone),
    });
    candidates.push({
      nt: NT_CONTRACTS,
      day,
      fireAt: firstLocalHourAfter(
        day.startsAt,
        typical ?? NT002_FALLBACK_HOUR,
        input.zone,
      ),
    });
  }
  candidates.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());

  for (const c of candidates) {
    const { nt, day } = c;
    const item = findNt(nt)!;
    if (c.fireAt.getTime() <= input.now.getTime()) {
      skip(nt, day.dayKey, 'past');
      continue;
    }
    if (c.fireAt.getTime() >= day.endsAt.getTime()) {
      skip(nt, day.dayKey, 'after_reset');
      continue;
    }
    if (!allowed(item.category)) {
      skip(nt, day.dayKey, SuppressReason.OPT_OUT);
      continue;
    }

    let copy: { variant: string; title: string; body: string } | null;
    let show = true;
    if (nt === NT_DAILY_REWARD) {
      if (day.claimed) {
        skip(nt, day.dayKey, 'claimed');
        continue;
      }
      // Daily Reward #16: a day with nothing set gives nothing; a reminder
      // for it would be fake urgency (Notifications key point 1).
      if (day.rc <= 0 && !day.rewardName) {
        skip(nt, day.dayKey, 'nothing_to_claim');
        continue;
      }
      const lastSeen = input.lastSeenAt?.getTime() ?? 0;
      if (c.fireAt.getTime() - lastSeen > NT001_PLAYED_WITHIN_DAYS * DAY) {
        skip(nt, day.dayKey, 'not_played_7d');
        continue;
      }
      // BF25: "NT-003 sent today" (collision: NT-003 wins).
      if (nt003InDay(day, input)) {
        skip(nt, day.dayKey, 'nt003_today');
        continue;
      }
      copy = nt001Copy(day, input.copyArm);
      // AB #19: the global holdout is exposed at the same point with
      // nothing sent while either NT-001 test runs.
      show = input.timeArm !== 'holdout' && input.copyArm !== 'holdout';
    } else {
      if (
        activeDays(
          input.sessionStarts,
          c.fireAt,
          input.zone,
          NT002_ACTIVE_WINDOW_DAYS,
        ) < NT002_ACTIVE_DAYS
      ) {
        skip(nt, day.dayKey, 'not_active_3_of_7');
        continue;
      }
      if (day.dayKey === todayKey && input.dailyMissionsDoneToday) {
        skip(nt, day.dayKey, 'missions_done');
        continue;
      }
      const v = item.variants[0];
      copy = v ? { variant: v.variant, title: v.title, body: v.body } : null;
    }
    if (!copy) {
      skip(nt, day.dayKey, 'no_copy');
      continue;
    }

    const g = guard(nt, c.fireAt, day.endsAt, nt === NT_CONTRACTS);
    if (!g.at) {
      skip(nt, day.dayKey, g.reason ?? 'window');
      continue;
    }
    if (nt === NT_CONTRACTS) {
      // Exclusion: any other push in the 4 hours before (sent or planned).
      const since = g.at.getTime() - NT002_QUIET_AFTER_PUSH_HOURS * HOUR;
      const recent = history.some(
        (h) => h.at.getTime() >= since && h.at.getTime() < g.at!.getTime(),
      );
      if (recent) {
        skip(nt, day.dayKey, 'push_in_last_4h');
        continue;
      }
    }

    entries.push({
      nt,
      dayKey: day.dayKey,
      fireAt: g.at,
      expiresAt: day.endsAt,
      category: item.category,
      variant: copy.variant,
      title: copy.title,
      body: copy.body,
      deeplink: item.deeplink,
      show,
      rcDay: nt === NT_DAILY_REWARD && day.rc > 0,
    });
    if (show) {
      history.push({
        nt,
        at: g.at,
        capExempt: false,
        priorityBand: priorityBand(nt),
      });
    }
  }

  entries.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
  return { entries, skipped };
}
