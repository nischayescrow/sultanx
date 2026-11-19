import * as z from 'zod';
import { catalogItem } from '@/modules/catalog/catalog.data';
import { AssetRarity } from '@/modules/assetData/schemas/assetData.schema';
import { localizedText } from './localized-text';

/**
 * `live_events` key (M24): every Live Event is one config record built from
 * one of the 4 templates (Live Events Overview #2, Rules #3: configured and
 * toggled via the admin-served remote config, no app update).
 *
 * Fixed by the GDD and therefore NOT config (Lobby Config #2: reward rates are
 * design changes): the 2× LXP of a boost weekend, the calendar RC on Day 1
 * (100) and Day 4 (150), the 7 calendar days, the Event Set depth band
 * (15–35%, Discount Engine #6 / DSC-004) and the 10 RG rounding (#11).
 */

export const LIVE_EVENT_TEMPLATES = [
  'cultural',
  'lxp_boost',
  'store_offer',
  'event_missions',
] as const;
export type LiveEventTemplate = (typeof LIVE_EVENT_TEMPLATES)[number];

/** Live Events · Event Types: a 7-day login calendar. */
export const CALENDAR_DAYS = 7;
/** Live Events · Event Types: RC on Day 1 (100 RC) and Day 4 (150 RC). */
export const CALENDAR_RC: Readonly<Record<number, number>> = { 1: 100, 4: 150 };
/** Live Events · Event Types: "a Rare cosmetic on Day 7". */
export const CALENDAR_RARE_DAY = 7;
/** Live Events · Event Types: LXP Boost weekend = 2× LXP (never RXP, RC or BPXP). */
export const LXP_BOOST_WEEKEND_MULTIPLIER = 2;
/** Discount Engine #6 / DSC-004: Event Set depth 15–35% vs the sum of parts; brief default 25%. */
export const EVENT_SET_DEPTH_MIN = 15;
export const EVENT_SET_DEPTH_MAX = 35;
export const EVENT_SET_DEPTH_DEFAULT = 25;
/** Discount Engine #22: at most 2 bundles live at once. */
export const MAX_BUNDLES_LIVE = 2;

const ITEM_CODE = /^[A-Z]{3}-\d{3}$/;
const EVENT_ID = /^[a-z0-9_-]{1,40}$/;

const itemCode = z
  .string()
  .regex(ITEM_CODE, 'expected an item id like DEC-051')
  .superRefine((code, ctx) => {
    if (!catalogItem(code)) {
      ctx.addIssue({
        code: 'custom',
        message: `${code} is not in the catalog`,
      });
    }
  });

/**
 * Cultural event login calendar (LIV-02). Days 1 and 4 pay the GDD RC and
 * take no item; every other day is one cosmetic, Day 7 a Rare one. `null` =
 * the item is not authored yet (placeholder: the day shows and pays nothing
 * until Live Ops sets it; open item for Ashish).
 */
const calendarDef = z
  .strictObject({
    items: z.strictObject({
      day2: itemCode.nullable(),
      day3: itemCode.nullable(),
      day5: itemCode.nullable(),
      day6: itemCode.nullable(),
      day7: itemCode.nullable(),
    }),
  })
  .superRefine((cal, ctx) => {
    const d7 = cal.items.day7 ? catalogItem(cal.items.day7) : null;
    if (d7 && d7.rarity !== AssetRarity.RARE) {
      ctx.addIssue({
        code: 'custom',
        path: ['items', 'day7'],
        message: 'Day 7 is a Rare cosmetic (Live Events · Event Types)',
      });
    }
  });

/** Event missions (Mission Machine task types SR1–SR6, LIV-03 / PRG-12e). */
const eventMissionDef = z.strictObject({
  id: z.string().regex(/^[a-z0-9_]{1,32}$/),
  task: z.enum(['SR1', 'SR2', 'SR3', 'SR4', 'SR5', 'SR6']),
  /** `any` = every mission-eligible mode (Mission Machine: no Custom Rooms). */
  mode: z.enum(['any', 'drift_duel', 'elimination', 'drift_club', 'training']),
  match_type: z.enum(['single_match', 'cumulative']),
  /** Progress target; SR1 in minutes (as the season catalog). */
  target: z.number().int().min(1).max(10_000_000),
  text: localizedText(120),
  /** BPXP on completion, to the active Battle Pass (Live Events #2: mission BPXP). */
  bpxp: z.number().int().min(0).max(1_000),
  /** Event cosmetic on completion; null = none / not authored yet. */
  item: itemCode.nullable(),
});

/** Event Set bundle (LIV-05, Discount Engine #17–23, DSC-004). */
const eventSetDef = z.strictObject({
  /** Permanent bundle id (Discount Engine #23), e.g. BND-001. */
  bundle_id: z.string().regex(/^BND-\d{3}$/),
  /** The set's items; RG-priced store cosmetics (Rare at their RG price, #18). */
  items: z
    .array(itemCode)
    .min(2)
    .max(6)
    .refine((codes) => new Set(codes).size === codes.length, 'items repeat'),
  depth_pct: z
    .number()
    .int()
    .min(EVENT_SET_DEPTH_MIN)
    .max(EVENT_SET_DEPTH_MAX)
    .default(EVENT_SET_DEPTH_DEFAULT),
});

const eventDef = z
  .strictObject({
    id: z.string().regex(EVENT_ID),
    template: z.enum(LIVE_EVENT_TEMPLATES),
    /** Live Ops switch (Rules #3). */
    enabled: z.boolean(),
    /** `[N]` until Ashish names the events (EN; AR from Phase 2). */
    name: localizedText(60),
    /** Art / colour theme key the client maps to board art, e.g. `ramadan`, `national_day`, `eid`. */
    theme: z.string().regex(/^[a-z0-9_]{1,32}$/),
    starts_at: z.iso.datetime(),
    ends_at: z.iso.datetime(),
    calendar: calendarDef.nullable().default(null),
    missions: z.array(eventMissionDef).max(10).default([]),
    set: eventSetDef.nullable().default(null),
  })
  .superRefine((e, ctx) => {
    if (Date.parse(e.starts_at) >= Date.parse(e.ends_at)) {
      ctx.addIssue({
        code: 'custom',
        path: ['ends_at'],
        message: 'starts_at must be before ends_at',
      });
    }
    const need = (field: 'calendar' | 'set', ok: boolean, why: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', path: [field], message: why });
    };
    need(
      'calendar',
      (e.template === 'cultural') === (e.calendar !== null),
      'a cultural event has the 7-day login calendar; other templates have none',
    );
    need(
      'set',
      e.template === 'store_offer' || e.set === null,
      'only a limited-time store offer carries an Event Set',
    );
    if (e.template === 'store_offer' && e.set === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['set'],
        message: 'a limited-time store offer needs its Event Set',
      });
    }
    if (e.template === 'event_missions' && e.missions.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['missions'],
        message: 'an event-missions event needs at least one mission',
      });
    }
    if (e.template !== 'event_missions' && e.missions.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['missions'],
        message: 'only the event-missions template carries missions',
      });
    }
    const ids = new Set<string>();
    e.missions.forEach((m, i) => {
      if (ids.has(m.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['missions', i, 'id'],
          message: `duplicate mission id ${m.id}`,
        });
      }
      ids.add(m.id);
    });
  });

export type LiveEventDef = z.infer<typeof eventDef>;
export type EventMissionDef = LiveEventDef['missions'][number];

/** Per-template cap on enabled events live at the same instant. */
const LIVE_AT_ONCE: Partial<Record<LiveEventTemplate, number>> = {
  cultural: 1,
  lxp_boost: 1,
  store_offer: MAX_BUNDLES_LIVE,
};

const liveAt = (e: LiveEventDef, t: number) =>
  Date.parse(e.starts_at) <= t && t < Date.parse(e.ends_at);

/**
 * Overlap limits between enabled events: Live Events #4 / #5 (max 1 cultural
 * + 1 boost weekend live at once) and Discount Engine #22 (max 2 bundles).
 * The most events live at once is reached at some event's start, so each
 * start is checked. The weekly Plate Drop Day (#11) is not a `live_events`
 * record (M20), so it never counts.
 */
export function overlapIssues(events: readonly LiveEventDef[]): Array<{
  index: number;
  message: string;
}> {
  const issues: Array<{ index: number; message: string }> = [];
  events.forEach((e, i) => {
    const max = LIVE_AT_ONCE[e.template];
    if (!e.enabled || max === undefined) return;
    const t = Date.parse(e.starts_at);
    const live = events.filter(
      (o) => o.enabled && o.template === e.template && liveAt(o, t),
    );
    if (live.length <= max) return;
    const others = live.filter((o) => o !== e).map((o) => o.id);
    issues.push({
      index: i,
      message:
        e.template === 'store_offer'
          ? `at most ${MAX_BUNDLES_LIVE} Event Sets live at once (Discount Engine #22); clashes with ${others.join(', ')}`
          : `at most 1 ${e.template === 'cultural' ? 'cultural event' : 'LXP Boost weekend'} live at once (Live Events #4-5); clashes with ${others.join(', ')}`,
    });
  });
  return issues;
}

export const liveEventsSchema = z
  .strictObject({
    /**
     * Discount Engine #5 / DSC-004: Bundles (Event Set) are paused at launch
     * ("rules kept for later"). Off = no Event Set is offered or sold.
     */
    event_sets_enabled: z.boolean().default(false),
    events: z.array(eventDef).max(200),
  })
  .superRefine((cfg, ctx) => {
    const seen = new Set<string>();
    cfg.events.forEach((e, i) => {
      if (seen.has(e.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['events', i, 'id'],
          message: `duplicate event id ${e.id}`,
        });
      }
      seen.add(e.id);
    });
    for (const issue of overlapIssues(cfg.events)) {
      ctx.addIssue({
        code: 'custom',
        path: ['events', issue.index],
        message: issue.message,
      });
    }
  });

export type LiveEventsConfig = z.infer<typeof liveEventsSchema>;

/** No events scheduled until Live Ops adds them (names / dates are `[N]`, open items). */
export const LIVE_EVENTS_DEFAULTS: LiveEventsConfig = {
  event_sets_enabled: false,
  events: [],
};

/**
 * Lobby Config #11: deals and prices need Bilkesh's approval: turning Event
 * Sets on, or adding / changing an enabled Event Set.
 */
export function liveEventPriceChange(
  next: LiveEventsConfig,
  current: LiveEventsConfig,
): string | null {
  if (next.event_sets_enabled && !current.event_sets_enabled) {
    return 'Event Sets switched on (deals and prices)';
  }
  const before = new Map(current.events.map((e) => [e.id, e]));
  const changed = next.events.filter(
    (e) =>
      e.template === 'store_offer' &&
      e.enabled &&
      JSON.stringify(e.set) !== JSON.stringify(before.get(e.id)?.set ?? null),
  );
  return changed.length > 0
    ? `Event Set price: ${changed.map((e) => e.id).join(', ')}`
    : null;
}
