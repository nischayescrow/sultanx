import {
  CALENDAR_DAYS,
  CALENDAR_RC,
  LXP_BOOST_WEEKEND_MULTIPLIER,
  type LiveEventDef,
  type LiveEventsConfig,
} from '../config/keys/live-events.schema';
import type { SeasonDef } from '../config/keys/season-calendar.schema';
import { riyadhDayKey } from '../clock/clock.util';
import { riyadhSeasonBounds, riyadhSeasonIndex } from '../clock/clock.util';

export type EventPhase = 'upcoming' | 'live' | 'ended';

export function eventPhase(e: LiveEventDef, at: Date): EventPhase {
  const t = at.getTime();
  if (t < Date.parse(e.starts_at)) return 'upcoming';
  if (t < Date.parse(e.ends_at)) return 'live';
  return 'ended';
}

/**
 * Live Events #1: an event sits inside one ranked season and never spans a
 * season reset. An event that would cross one is not scheduled (logged by
 * the service) rather than silently cut.
 */
export function withinOneSeason(
  e: LiveEventDef,
  seasons: readonly SeasonDef[],
): boolean {
  const first = riyadhSeasonIndex(new Date(e.starts_at), seasons);
  const last = riyadhSeasonIndex(new Date(Date.parse(e.ends_at) - 1), seasons);
  return first > 0 && first === last;
}

/** Why an event write is refused: the window crosses the season reset at `boundary`. */
export type SeasonBoundaryIssue = {
  event_id: string;
  boundary: string;
  message: string;
};

/**
 * Live Events #1, server side (M26, Maulik §65 M7): a new event, or one whose
 * window changed, may not cross a season boundary. Untouched events are not
 * re-checked. `boundary` is the reset instant inside the window (the first
 * season's start when the window begins before season 1).
 */
export function seasonBoundaryIssue(
  next: LiveEventsConfig,
  current: LiveEventsConfig,
  seasons: readonly SeasonDef[],
): SeasonBoundaryIssue | null {
  const before = new Map(current.events.map((e) => [e.id, e]));
  for (const e of next.events) {
    const old = before.get(e.id);
    if (old && old.starts_at === e.starts_at && old.ends_at === e.ends_at) {
      continue;
    }
    const first = riyadhSeasonIndex(new Date(e.starts_at), seasons);
    const last = riyadhSeasonIndex(
      new Date(Date.parse(e.ends_at) - 1),
      seasons,
    );
    if (first === last) continue;
    const boundary =
      first === 0
        ? riyadhSeasonBounds(1, seasons).start
        : riyadhSeasonBounds(first, seasons).end;
    return {
      event_id: e.id,
      boundary: boundary.toISOString(),
      message: `${e.id} crosses the season boundary at ${boundary.toISOString()} (Live Events #1: an event never spans a season reset)`,
    };
  }
  return null;
}

/**
 * The events the game knows about at `at`: enabled, not ended, inside one
 * season. Live first (earliest end first), then upcoming (earliest start).
 */
export function scheduledEvents(
  cfg: LiveEventsConfig,
  at: Date,
  seasons: readonly SeasonDef[],
): LiveEventDef[] {
  return cfg.events
    .filter(
      (e) =>
        e.enabled &&
        eventPhase(e, at) !== 'ended' &&
        withinOneSeason(e, seasons) &&
        // Discount Engine #5: Event Sets paused at launch
        (e.template !== 'store_offer' || cfg.event_sets_enabled),
    )
    .sort((a, b) => {
      const pa = eventPhase(a, at) === 'live' ? 0 : 1;
      const pb = eventPhase(b, at) === 'live' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return pa === 0
        ? Date.parse(a.ends_at) - Date.parse(b.ends_at)
        : Date.parse(a.starts_at) - Date.parse(b.starts_at);
    });
}

/**
 * LXP multiplier of a live LXP Boost weekend at `at` (2×), or null. LXP only:
 * never RXP, RC or BPXP (Live Events · Event Types). The no-stack rule with
 * the Daily Reward boost is `highestLxpMultiplier` in LxpBoostService.
 */
export function boostMultiplierAt(
  live: readonly LiveEventDef[],
  at: Date,
): number | null {
  return live.some(
    (e) => e.template === 'lxp_boost' && eventPhase(e, at) === 'live',
  )
    ? LXP_BOOST_WEEKEND_MULTIPLIER
    : null;
}

// ---------------------------------------------------------------------------
// Cultural event 7-day login calendar (LIV-02)
// ---------------------------------------------------------------------------

export type CalendarDayState =
  /** Claimed on an earlier day. */
  | 'claimed'
  /** Claimed today (LIV-02c). */
  | 'claimed_today'
  /** The day that can be claimed now (LIV-02b). */
  | 'claimable'
  /** The next day, opens on the next Riyadh day (LIV-02c "come back tomorrow"). */
  | 'tomorrow'
  /** An earlier event day not claimed on its day: gone (LIV-02 "A missed day cannot be claimed later"). */
  | 'missed'
  | 'locked';

export type CalendarClaim = { day: number; dayKey: string };

export type CalendarDayReward = {
  day: number;
  /** RC before any multiplier (Day 1 100, Day 4 150); 0 on item days. */
  rc: number;
  /** Item id, or null (RC day, or not authored yet). */
  item: string | null;
};

/** The GDD reward of each calendar day for this event's configured items. */
export function calendarRewards(e: LiveEventDef): CalendarDayReward[] {
  const items = e.calendar?.items;
  const itemOf: Record<number, string | null> = {
    2: items?.day2 ?? null,
    3: items?.day3 ?? null,
    5: items?.day5 ?? null,
    6: items?.day6 ?? null,
    7: items?.day7 ?? null,
  };
  return Array.from({ length: CALENDAR_DAYS }, (_, i) => {
    const day = i + 1;
    return { day, rc: CALENDAR_RC[day] ?? 0, item: itemOf[day] ?? null };
  });
}

/**
 * Claims open only when every item day is authored: a day must never pay
 * nothing (the items are open items until Ashish names them).
 */
export function calendarReady(e: LiveEventDef): boolean {
  return (
    e.calendar !== null &&
    calendarRewards(e).every((d) => d.rc > 0 || d.item !== null)
  );
}

/**
 * The event's own day at `at`: Day 1 is the Riyadh day the event starts on
 * (Day n of 7 on LIV-01 / LIV-02). 0 or less before the start.
 */
export function eventDay(startsAt: string | Date, at: Date): number {
  const start = Date.parse(`${riyadhDayKey(new Date(startsAt))}T00:00:00Z`);
  const today = Date.parse(`${riyadhDayKey(at)}T00:00:00Z`);
  return Math.round((today - start) / 86_400_000) + 1;
}

/**
 * Day n pays only on event day n (UI 2 LIV-02: "One reward for each day you
 * log in ... A missed day cannot be claimed later"; the GDD is silent, open
 * item for Ashish). Days after Day 7 pay nothing.
 */
export function calendarStates(
  claims: readonly CalendarClaim[],
  today: number,
  open: boolean,
): CalendarDayState[] {
  const claimedToday = claims.some((c) => c.day === today);
  return Array.from({ length: CALENDAR_DAYS }, (_, i) => {
    const day = i + 1;
    if (claims.some((c) => c.day === day)) {
      return day === today ? 'claimed_today' : 'claimed';
    }
    if (!open || day > today + 1) return 'locked';
    if (day < today) return 'missed';
    if (day === today) return 'claimable';
    return claimedToday ? 'tomorrow' : 'locked';
  });
}

/** The day a claim now would pay, or null (claimed today / past Day 7 / closed). */
export function claimableDay(
  claims: readonly CalendarClaim[],
  today: number,
  open: boolean,
): number | null {
  const i = calendarStates(claims, today, open).indexOf('claimable');
  return i < 0 ? null : i + 1;
}

// ---------------------------------------------------------------------------
// Event Set (LIV-05, Discount Engine #17–23, DSC-004)
// ---------------------------------------------------------------------------

export type SetItemPrice = { code: string; priceRg: number; owned: boolean };

export type EventSetPrice = {
  /** Discount Engine #19: hidden when the Captain owns every item or all but one. */
  hidden: boolean;
  /** Full set ("Event Set", LIV-05a) or the rest of it ("Complete the set", LIV-05b). */
  kind: 'full' | 'complete';
  depth_pct: number;
  /** Sum of the current list prices of the items still to buy ('was', #12). */
  was_rg: number;
  /** RG to pay: rounded down to the nearest 10 (#11). */
  price_rg: number;
  /** Bundle share of each item (#19 deduction basis), RG, before rounding. */
  shares: Array<{ code: string; share_rg: number; owned: boolean }>;
};

const floor10 = (rg: number) => Math.floor(rg / 10) * 10;

/**
 * Discount Engine #18: RG only, `depth_pct` below the sum of the current list
 * prices; #19: owned items are deducted at their bundle-share price; #11:
 * rounded down to 10 RG.
 */
export function eventSetPrice(
  items: readonly SetItemPrice[],
  depthPct: number,
): EventSetPrice {
  const keep = (100 - depthPct) / 100;
  const shares = items.map((i) => ({
    code: i.code,
    share_rg: i.priceRg * keep,
    owned: i.owned,
  }));
  const full = items.reduce((s, i) => s + i.priceRg, 0);
  const bundle = full * keep;
  const ownedShare = shares
    .filter((s) => s.owned)
    .reduce((s, x) => s + x.share_rg, 0);
  const owned = items.filter((i) => i.owned).length;
  return {
    hidden: owned >= items.length - 1,
    kind: owned === 0 ? 'full' : 'complete',
    depth_pct: depthPct,
    was_rg: items.filter((i) => !i.owned).reduce((s, i) => s + i.priceRg, 0),
    price_rg: floor10(bundle - ownedShare),
    shares,
  };
}
