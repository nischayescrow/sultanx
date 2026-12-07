import { BP_TIERS } from '@/modules/config/keys/battle-passes.schema';
import {
  addDays,
  localClock,
  localInstant,
} from '@/modules/notif/notif-policy';

/**
 * BF25 senders (Notifications › Catalog / Triggers, QA gap 2026-11-26):
 * the pure rules, so specs and the services share them.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** A target no zone ever reaches (the bucket is skipped). */
export const NEVER = new Date(8.64e15);

// ── NT-003 Weekly Contracts expiring ──

/** "24 h before the weekly reset", sent only 10:00–21:00 local (Triggers). */
export const NT003_LEAD_MS = 24 * HOUR;
export const NT003_FROM = '10:00';
export const NT003_UNTIL = '21:00';
/** ">=2 weekly missions incomplete" (Triggers). */
export const NT003_MIN_LEFT = 2;
/** Skip "lapsed >7d" (Triggers). */
export const NT003_LAPSED_MS = 7 * DAY;
/**
 * Audience "completed >=1 weekly in the past 2 cycles". TODO(BF25
 * Q-Ashish-6): read as this week and the 2 weeks before it (same season).
 */
export const NT003_AUDIENCE_WEEKS = 2;

/**
 * The first instant on or after `reset − 24 h` whose local time is in
 * 10:00–21:00 and before the reset; {@link NEVER} when there is none.
 */
export function nt003Target(reset: Date, zone: string): Date {
  const from = new Date(reset.getTime() - NT003_LEAD_MS);
  const local = localClock(from, zone);
  const open = localInstant(local.date, NT003_FROM, zone);
  const close = localInstant(local.date, NT003_UNTIL, zone);
  let t: Date;
  if (from < open) t = open;
  else if (from < close) t = from;
  else t = localInstant(addDays(local.date, 1), NT003_FROM, zone);
  return t < reset ? t : NEVER;
}

/** How long the bucket stays open after its target: until 21:00 local or the reset. */
export function nt003Window(reset: Date, zone: string): number {
  const t = nt003Target(reset, zone);
  if (t === NEVER) return 0;
  const close = localInstant(localClock(t, zone).date, NT003_UNTIL, zone);
  const end = close < reset ? close : reset;
  return Math.max(0, end.getTime() - t.getTime());
}

export interface WeeklyMission {
  missionId: number;
  week: number;
  target: number;
  difficulty: string;
}

export interface ProgressItem {
  missionId: number;
  count: number;
  status: string;
}

/** COMPLETED / CLAIMED, or the count already at the target. */
export function missionDone(m: WeeklyMission, p?: ProgressItem): boolean {
  if (!p) return false;
  return (
    p.status === 'COMPLETED' || p.status === 'CLAIMED' || p.count >= m.target
  );
}

/**
 * One Captain's NT-003: the open weekly missions of `week`, or null when the
 * Captain is not in the audience or fewer than 2 are open.
 */
export function nt003Due(
  weekly: readonly WeeklyMission[],
  week: number,
  progress: readonly ProgressItem[],
): WeeklyMission[] | null {
  const byId = new Map(progress.map((p) => [p.missionId, p]));
  const engaged = weekly.some(
    (m) =>
      m.week <= week &&
      m.week >= week - NT003_AUDIENCE_WEEKS &&
      missionDone(m, byId.get(m.missionId)),
  );
  if (!engaged) return null;
  const open = weekly.filter(
    (m) => m.week === week && !missionDone(m, byId.get(m.missionId)),
  );
  return open.length >= NT003_MIN_LEFT ? open : null;
}

// ── NT-006 BPXP weekly pacing (LOB-07a) ──

/** "BP behind pace for T30 by >5 tiers" (Catalog / Triggers). */
export const NT006_BEHIND_TIERS = 5;
/** Skip "season week 1" = the pass's first 7 days (Triggers). */
export const NT006_SKIP_FIRST_MS = 7 * DAY;

export interface PaceCard {
  tierNow: number;
  tierTarget: number;
  tiersPerWeek: number;
  /** The tier a steady pace would be at now. */
  expected: number;
}

/**
 * NT-006 pace against the T30 path (linear over the pass month). Null when
 * the Captain is on pace (behind by 5 tiers or less), done, or in week 1.
 */
export function nt006Pace(
  tier: number,
  start: Date,
  end: Date,
  now: Date,
): PaceCard | null {
  if (tier >= BP_TIERS) return null;
  if (now.getTime() < start.getTime() + NT006_SKIP_FIRST_MS) return null;
  if (now >= end) return null;
  const span = end.getTime() - start.getTime();
  const expected = Math.floor(
    (BP_TIERS * (now.getTime() - start.getTime())) / span,
  );
  if (expected - tier <= NT006_BEHIND_TIERS) return null;
  const daysLeft = Math.max(1, (end.getTime() - now.getTime()) / DAY);
  // TODO(BF25 Q-Ashish-9): the last days can ask for more than 30 a week.
  const tiersPerWeek = Math.ceil(((BP_TIERS - tier) * 7) / daysLeft);
  return { tierNow: tier, tierTarget: BP_TIERS, tiersPerWeek, expected };
}

// ── NT-007 BP milestone within reach ──

/** Spine milestones (Battle Pass: T3 car, T20 character, T30 capstone). */
export const NT007_MILESTONES = [3, 20, 30] as const;
/** "tier in {1-2 below milestone}" (Catalog). */
export const NT007_WITHIN = 2;
/** "no bp_event for 3 days" (Triggers): no Battle Pass activity for 3 days. */
export const NT007_IDLE_MS = 3 * DAY;
/** "Evening local". TODO(BF25 Q-Ashish-1): the hour (interim 19:00, before quiet hours). */
export const NT007_SLOT = '19:00';
export const NT007_WINDOW_MS = 4 * HOUR;
/** `{milestone_name}`. TODO(BF25 Q-Ashish-2): the GDD names no text. */
export const NT007_MILESTONE_NAMES: Readonly<Record<number, string>> = {
  3: 'Tier 3 reward',
  20: 'Tier 20 reward',
  30: 'Tier 30 capstone',
};

/** The milestone 1–2 tiers above `tier` (participants: tier >= 1), or null. */
export function nt007Milestone(tier: number): number | null {
  if (tier < 1) return null;
  for (const m of NT007_MILESTONES) {
    const left = m - tier;
    if (left >= 1 && left <= NT007_WITHIN) return m;
  }
  return null;
}

// ── NT-028 Grace week open ──

/** "grace day 1, 12:00 local" (Triggers). */
export const NT028_SLOT = '12:00';
export const NT028_WINDOW_MS = 11 * HOUR;

/** 12:00 local on the first local date whose 12:00 is at or after the grace start. */
export function nt028Target(graceStart: Date, zone: string): Date {
  const local = localClock(graceStart, zone);
  const t = localInstant(local.date, NT028_SLOT, zone);
  return t >= graceStart
    ? t
    : localInstant(addDays(local.date, 1), NT028_SLOT, zone);
}

/** Participants with 1 <= tier < 30 (skip completed T30 or tier 0). */
export function nt028Eligible(tier: number): boolean {
  return tier >= 1 && tier < BP_TIERS;
}

// ── Permission re-ask (Android; Notifications › Permission) ──

export const REASK_MOMENTS = ['first_auction_bid', 'first_sub'] as const;
export type ReaskMoment = (typeof REASK_MOMENTS)[number];
/** "after 30d" (Permission). TODO(BF25 Q-Ashish-7): from the last ask. */
export const REASK_AFTER_MS = 30 * DAY;
/** "max 2 lifetime re-asks". */
export const REASK_MAX = 2;
/** The moment is the Captain's first: their earliest bid / sub is this recent. */
export const REASK_MOMENT_FRESH_MS = 15 * MIN;

export interface ReaskInput {
  now: Date;
  moment: ReaskMoment;
  /** The OS permission the client reports. */
  permission: string;
  /** The Captain's earliest bid / sub of that kind; null = none. */
  firstAt: Date | null;
  /** The last permission ask (FTU-06 or a re-ask); null = none recorded. */
  lastAskAt: Date | null;
  accountCreatedAt: Date | null;
  reasks: number;
  momentsUsed: readonly string[];
}

/** Why the pre-prompt is not shown again, or null = show it. */
export function reaskBlock(i: ReaskInput): string | null {
  if (i.permission !== 'denied') return 'not_denied';
  if (i.reasks >= REASK_MAX) return 'max_reasks';
  if (i.momentsUsed.includes(i.moment)) return 'moment_used';
  if (!i.firstAt) return 'no_moment';
  if (i.now.getTime() - i.firstAt.getTime() > REASK_MOMENT_FRESH_MS) {
    return 'not_first';
  }
  const since = i.lastAskAt ?? i.accountCreatedAt;
  if (!since || i.now.getTime() - since.getTime() < REASK_AFTER_MS) {
    return 'too_soon';
  }
  return null;
}
