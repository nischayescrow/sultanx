import {
  abBuckets,
  AB_GLOBAL_HOLDOUT_BUCKETS,
  inGlobalHoldout,
} from '@/modules/config/ab.service';
import { AB_BUCKETS } from '@/modules/config/keys/ab.schema';
import type { NotifGuardrails } from '@/modules/config/keys/notif-guardrails.schema';
import { isTimeZone } from '@/modules/config/keys/notif-guardrails.schema';

/**
 * Fixed GDD rules (not remote-config flags; Notifications Architecture lists
 * only the kill switch, caps and quiet-hour bounds as tunable):
 * - Ramadan mode: marketing-class sends only 19:30–23:30 local (Guardrails);
 * - dedupe: same NT to the same Captain for the same trigger 20 h (daily
 *   types) / 72 h (Rules #9; key user + NT + trigger, Ashish §54 #11);
 * - priority: one winner per 4-hour slot (Rules #8);
 * - device zone unknown: the server clock, Asia/Riyadh.
 */
export const RAMADAN_WINDOW = { start: '19:30', end: '23:30' } as const;
export const DEDUPE_HOURS = { daily: 20, other: 72 } as const;
export const COLLISION_SLOT_HOURS = 4;
export const NOTIF_FALLBACK_TZ = 'Asia/Riyadh';
import { NotifCategory, SuppressReason } from './types/notif.types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const WEEKDAY: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

/** A Captain's clock: local minute of day, local day/week starts as instants. */
export interface LocalClock {
  zone: string;
  minutes: number;
  /** ISO weekday 1 = Monday. */
  weekday: number;
  /** Local date `YYYY-MM-DD`. */
  date: string;
  dayStart: Date;
  weekStart: Date;
}

export const clockMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** A window that passes midnight (23:00–09:00) stays open across it. */
export function inWindow(minutes: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end
    ? minutes >= start && minutes < end
    : minutes >= start || minutes < end;
}

function parts(at: Date, zone: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const read = (type: string) => fmt.find((p) => p.type === type)?.value ?? '';
  return {
    y: Number(read('year')),
    mo: Number(read('month')),
    d: Number(read('day')),
    h: Number(read('hour')) % 24,
    mi: Number(read('minute')),
    s: Number(read('second')),
    wd: WEEKDAY[read('weekday')] ?? 1,
  };
}

/** Minutes east of UTC for `zone` at `at`. */
export function zoneOffsetMin(at: Date, zone: string): number {
  const p = parts(at, zone);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / MIN);
}

/** The instant of local `YYYY-MM-DD` + `HH:MM` in `zone`. */
export function localInstant(date: string, hhmm: string, zone: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, mo - 1, d) + clockMinutes(hhmm) * MIN;
  // Two passes settle the offset across a DST edge.
  let at = guess - zoneOffsetMin(new Date(guess), zone) * MIN;
  at = guess - zoneOffsetMin(new Date(at), zone) * MIN;
  return new Date(at);
}

export function localClock(at: Date, zone: string): LocalClock {
  const p = parts(at, zone);
  const date = `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  const dayStart = localInstant(date, '00:00', zone);
  return {
    zone,
    minutes: p.h * 60 + p.mi,
    weekday: p.wd,
    date,
    dayStart,
    weekStart: new Date(dayStart.getTime() - (p.wd - 1) * DAY),
  };
}

/** Local date `days` after `date`. */
export function addDays(date: string, days: number): string {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d) + days * DAY)
    .toISOString()
    .slice(0, 10);
}

/** The Captain's zone: device zone, else a fixed offset, else the fallback. */
export function zoneOf(
  profile: { tzName?: string | null; tzOffsetMin?: number | null } | null,
  fallback: string,
): string {
  if (profile?.tzName && isTimeZone(profile.tzName)) return profile.tzName;
  if (typeof profile?.tzOffsetMin === 'number') {
    // Etc/GMT zones are whole hours with the sign reversed.
    const h = Math.round(profile.tzOffsetMin / 60);
    if (h === 0) return 'UTC';
    if (h >= -12 && h <= 14) return `Etc/GMT${h > 0 ? '-' : '+'}${Math.abs(h)}`;
  }
  return isTimeZone(fallback) ? fallback : 'Asia/Riyadh';
}

/** Recent push of the Captain, from send_log (sent rows only). */
export interface RecentPush {
  nt: string;
  /** Source event id; user + NT + trigger is the dedupe key (Rules #9). */
  triggerRef?: string | null;
  at: Date;
  capExempt: boolean;
  priorityBand: number;
}

export interface PolicyInput {
  now: Date;
  zone: string;
  nt: string;
  /** Source event id of this push (Rules #9 dedupe key with user + NT). */
  triggerRef?: string | null;
  daily: boolean;
  capExempt: boolean;
  priorityBand: number;
  category: NotifCategory;
  guardrails: NotifGuardrails;
  /** Sent pushes of the last 8 days. */
  history: RecentPush[];
  fatigued: boolean;
  /** This week has both a drop and the season end (cap 8). */
  overlapWeek: boolean;
  /** Inside the Ramadan dates and the Captain is in an SG-14 geo. */
  ramadan: boolean;
}

export interface PolicyDecision {
  reason: SuppressReason | null;
  /** Quiet hours / Ramadan: the earliest instant the push may go instead. */
  deferUntil: Date | null;
  localMinute: number;
}

/**
 * EX-036 exposure point (Ashish M25 QC, A/B Testing Rule 19): a capped-class
 * push on a local day that already has one capped push sent, which the live
 * caps and the 4-hour slot would let through. That is where the arms differ
 * (A, cap 2, sends it; B, cap 1, stops it), so every arm and the holdout are
 * exposed at this same point. `input` carries the live guardrails.
 */
export function capTestExposurePoint(input: PolicyInput): boolean {
  if (input.capExempt) return false;
  const { dayStart } = localClock(input.now, input.zone);
  const today = input.history.filter(
    (r) => !r.capExempt && r.at >= dayStart,
  ).length;
  if (today < 1) return false;
  const { reason } = decide(input);
  return reason !== SuppressReason.CAP && reason !== SuppressReason.COLLISION;
}

/**
 * Guardrails for one push, in the order the send service applies them after
 * the kill switch: caps, then the 4-hour priority slot → quiet hours → the
 * Ramadan window → dedupe. Category opt-outs are checked by the caller last.
 * Transactional types skip caps, the slot, quiet hours and the Ramadan
 * window: they are sent at once (Rules #7, Ashish §54 #12: receipts, refunds,
 * support replies, NT-005 / 029 / 030 / 037–039, NT-018 Won / Refund).
 * Every other push keeps quiet hours ("no sends land in window": shift or
 * drop). Dedupe blocks the same NT for the same trigger only (Rules #9).
 */
export function decide(input: PolicyInput): PolicyDecision {
  const g = input.guardrails;
  const clock = localClock(input.now, input.zone);
  const out = (
    reason: SuppressReason | null,
    deferUntil: Date | null = null,
  ) => ({
    reason,
    deferUntil,
    localMinute: clock.minutes,
  });

  if (!input.capExempt) {
    const marketing = input.history.filter((r) => !r.capExempt);
    const today = marketing.filter((r) => r.at >= clock.dayStart).length;
    const week = marketing.filter((r) => r.at >= clock.weekStart).length;
    const weeklyCap = input.fatigued
      ? Math.min(g.weekly_cap_fatigued, g.weekly_cap)
      : input.overlapWeek
        ? Math.max(g.weekly_cap, g.weekly_cap_overlap)
        : g.weekly_cap;
    if (today >= g.daily_cap || week >= weeklyCap) {
      return out(SuppressReason.CAP);
    }
    // One winner per slot (Rules #8): a recent push of the same or a
    // higher priority band holds the slot.
    const slotSince = input.now.getTime() - COLLISION_SLOT_HOURS * HOUR;
    if (
      marketing.some(
        (r) =>
          r.at.getTime() >= slotSince && r.priorityBand <= input.priorityBand,
      )
    ) {
      return out(SuppressReason.COLLISION);
    }
  }

  const quietStart = clockMinutes(g.quiet_hours.start);
  const quietEnd = clockMinutes(g.quiet_hours.end);
  if (!input.capExempt && inWindow(clock.minutes, quietStart, quietEnd)) {
    const date =
      clock.minutes >= quietEnd && quietStart > quietEnd
        ? addDays(clock.date, 1)
        : clock.date;
    return out(
      SuppressReason.QUIET,
      localInstant(date, g.quiet_hours.end, input.zone),
    );
  }

  if (input.ramadan && !input.capExempt) {
    const start = clockMinutes(RAMADAN_WINDOW.start);
    const end = clockMinutes(RAMADAN_WINDOW.end);
    if (!inWindow(clock.minutes, start, end)) {
      const date = clock.minutes >= start ? addDays(clock.date, 1) : clock.date;
      return out(
        SuppressReason.RAMADAN,
        localInstant(date, RAMADAN_WINDOW.start, input.zone),
      );
    }
  }

  const gapMs = (input.daily ? DEDUPE_HOURS.daily : DEDUPE_HOURS.other) * HOUR;
  const trigger = input.triggerRef ?? null;
  if (
    input.history.some(
      (r) =>
        r.nt === input.nt &&
        (r.triggerRef ?? null) === trigger &&
        r.at.getTime() > input.now.getTime() - gapMs,
    )
  ) {
    return out(SuppressReason.DEDUPE);
  }

  return out(null);
}

/**
 * The A/B global holdout GH: 5 % of all Captains (Layers sheet). Read at call
 * time, not at module load: ab.service sits in an import cycle (config →
 * redis → socket → auth → … → ab-hooks → ab.service), so depending on load
 * order its constants can still be undefined here, which made this NaN.
 */
export function notifGlobalHoldoutPercent(): number {
  return (AB_GLOBAL_HOLDOUT_BUCKETS / AB_BUCKETS) * 100;
}

/**
 * BF17: the permanent notification holdout IS the A/B global holdout (AB
 * Layers GH "shares holdout infra"; Notifications: one permanent 5 %
 * group), so a campaign's `holdout_percent` always holds out GH first.
 * Above 5 %, a sticky per-Captain slice of the other Captains is added so
 * the total is `percent` of all Captains; 0 holds out nobody.
 */
export function inNotifHoldout(
  userId: string,
  percent: number | null | undefined,
): boolean {
  if (!percent || percent <= 0) return false;
  if (inGlobalHoldout(userId)) return true;
  const gh = notifGlobalHoldoutPercent();
  if (percent <= gh) return false;
  const share = (percent - gh) / (100 - gh);
  return (
    abBuckets(`${userId}notif_holdout`)[0] < Math.round(share * AB_BUCKETS)
  );
}

/** A/B arm per Captain and campaign (stable). */
export function abArm(
  userId: string,
  campaignId: string,
  splitB: number,
): 'A' | 'B' {
  let h = 2166136261;
  for (const ch of `ab:${campaignId}:${userId}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100 < splitB ? 'B' : 'A';
}
