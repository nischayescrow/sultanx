import type { LocalizedText } from "../game-config/game-config.type";

/**
 * DriftGame `live_events` key (M24, `config/keys/live-events.schema.ts`).
 * DriftGame validates every write (config admin API), so these types only
 * describe the ADM-10a / 10b pages.
 */

export const LIVE_EVENT_TEMPLATES = ["cultural", "lxp_boost", "store_offer", "event_missions"] as const;
export type LiveEventTemplate = (typeof LIVE_EVENT_TEMPLATES)[number];

export const TEMPLATE_LABEL: Record<LiveEventTemplate, string> = {
  cultural: "Cultural event",
  lxp_boost: "LXP Boost weekend",
  store_offer: "Limited-time store offer",
  event_missions: "Event missions",
};

/** Live Events · Event Types: the 7-day login calendar's fixed RC days. */
export const CALENDAR_RC: Readonly<Record<number, number>> = { 1: 100, 4: 150 };
export const CALENDAR_ITEM_DAYS = ["day2", "day3", "day5", "day6", "day7"] as const;
export type CalendarItemDay = (typeof CALENDAR_ITEM_DAYS)[number];

/** Discount Engine #6 / DSC-004: Event Set depth band; #22: at most 2 bundles live. */
export const EVENT_SET_DEPTH_MIN = 15;
export const EVENT_SET_DEPTH_MAX = 35;
export const EVENT_SET_DEPTH_DEFAULT = 25;
export const MAX_BUNDLES_LIVE = 2;
/** DriftGame schema limits. */
export const MAX_MISSIONS = 10;
export const SET_ITEMS_MIN = 2;
export const SET_ITEMS_MAX = 6;

export const MISSION_TASKS = ["SR1", "SR2", "SR3", "SR4", "SR5", "SR6"] as const;
export const MISSION_MODES = ["any", "drift_duel", "elimination", "drift_club", "training"] as const;
export const MATCH_TYPES = ["single_match", "cumulative"] as const;

export type EventMission = {
  id: string;
  task: (typeof MISSION_TASKS)[number];
  mode: (typeof MISSION_MODES)[number];
  match_type: (typeof MATCH_TYPES)[number];
  target: number;
  text: LocalizedText;
  bpxp: number;
  item: string | null;
};

export type EventCalendar = { items: Record<CalendarItemDay, string | null> };

export type EventSet = { bundle_id: string; items: string[]; depth_pct: number };

export type LiveEvent = {
  id: string;
  template: LiveEventTemplate;
  enabled: boolean;
  name: LocalizedText;
  theme: string;
  starts_at: string;
  ends_at: string;
  calendar: EventCalendar | null;
  missions: EventMission[];
  set: EventSet | null;
};

export type LiveEventsConfig = { event_sets_enabled: boolean; events: LiveEvent[] };

/** `calendar_windows` key (shared live-ops calendar: Ramadan + A/B / Live Ops freezes). */
export type CalendarWindowsConfig = {
  ramadan: { from: string; to: string; geos: string[] } | null;
  freeze_windows: { id: string; label: string; from: string; to: string }[];
};

/** Off = in the live version but switched off; Draft = not in the live version yet. */
export type EventStatus = "draft" | "off" | "scheduled" | "live" | "ended";
