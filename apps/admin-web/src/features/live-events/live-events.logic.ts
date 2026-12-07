import type { PopupsConfig, SeasonDef } from "../game-config/game-config.type";
import type { CatalogItem } from "../battle-pass/battle-pass.type";
import {
  CALENDAR_ITEM_DAYS,
  EVENT_SET_DEPTH_DEFAULT,
  EVENT_SET_DEPTH_MAX,
  EVENT_SET_DEPTH_MIN,
  MAX_BUNDLES_LIVE,
  MAX_MISSIONS,
  SET_ITEMS_MAX,
  SET_ITEMS_MIN,
  TEMPLATE_LABEL,
  type CalendarWindowsConfig,
  type EventStatus,
  type LiveEvent,
  type LiveEventTemplate,
  type LiveEventsConfig,
} from "./live-events.type";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** The game's server clock is Asia/Riyadh (UTC+3, no daylight saving). */
const RIYADH_MS = 3 * 3_600_000;
const EVENT_ID = /^[a-z0-9_-]{1,40}$/;
const THEME = /^[a-z0-9_]{1,32}$/;
const ITEM_CODE = /^[A-Z]{3}-\d{3}$/;
const BUNDLE_ID = /^BND-\d{3}$/;
const MISSION_ID = /^[a-z0-9_]{1,32}$/;

const at = (iso: string) => Date.parse(iso);

/** "1 Jan" / "1 Jan 2027" on the Riyadh clock. */
export const riyadhDay = (ms: number, withYear = false) =>
  new Date(ms + RIYADH_MS).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

// ---------------------------------------------------------------- seasons

export type SeasonWindow = { id: number; label: string; from: number; to: number };

/** 1st of `YYYY-MM` + `add` months, 00:00 Riyadh, as epoch ms. */
const monthStart = (month: string, add = 0) => {
  const [y, m] = month.split("-").map(Number);
  return Date.UTC(y, m - 1 + add, 1) - RIYADH_MS;
};

/** Season calendar (ADM-41) → windows [from, to) on the Riyadh clock. */
export const seasonWindows = (seasons: readonly SeasonDef[]): SeasonWindow[] =>
  seasons
    .filter((s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s.start) && s.months > 0)
    .map((s) => ({
      id: s.id,
      label: s.name?.en?.trim() || `Season ${s.id}`,
      from: monthStart(s.start),
      to: monthStart(s.start, s.months),
    }))
    .sort((a, b) => a.from - b.from);

/** "Ramadan season · 1 Feb – 31 Mar 2027". */
export const seasonTitle = (s: SeasonWindow) =>
  `${s.label} · ${riyadhDay(s.from)} – ${riyadhDay(s.to - 1, true)}`;

/** The season live at `now`, else the next one, else the last one. */
export const defaultSeason = (windows: readonly SeasonWindow[], now: number) =>
  windows.find((s) => s.from <= now && now < s.to) ??
  windows.find((s) => s.from > now) ??
  windows[windows.length - 1] ??
  null;

/** The season the event starts in. */
export const seasonOfEvent = (e: Pick<LiveEvent, "starts_at">, windows: readonly SeasonWindow[]) => {
  const t = at(e.starts_at);
  return windows.find((s) => s.from <= t && t < s.to) ?? null;
};

/** Live Events Rules #1: an event never crosses a season boundary. */
export const insideOneSeason = (e: Pick<LiveEvent, "starts_at" | "ends_at">, windows: readonly SeasonWindow[]) => {
  const season = seasonOfEvent(e, windows);
  return !!season && at(e.ends_at) <= season.to;
};

// ---------------------------------------------------------------- calendar grid

/** Week columns of a season (board ADM-10a: "Week of 1 Jan … 26 Feb"). */
export const seasonWeeks = (s: SeasonWindow) => {
  const count = Math.max(1, Math.ceil((s.to - s.from) / WEEK_MS));
  return Array.from({ length: count }, (_, i) => riyadhDay(s.from + i * WEEK_MS));
};

/**
 * CSS grid column ("a / b") of [from, to) inside the season grid, where
 * column 1 is the lane label; null when the window misses the season.
 */
export const barColumn = (from: number, to: number, s: SeasonWindow, weeks: number) => {
  const a = Math.max(from, s.from);
  const b = Math.min(to, s.to);
  if (a >= b) return null;
  const first = Math.floor((a - s.from) / WEEK_MS);
  const last = Math.min(weeks, Math.max(first + 1, Math.ceil((b - s.from) / WEEK_MS)));
  return `${first + 2} / ${last + 2}`;
};

// ---------------------------------------------------------------- one event

/** Live Events · Event Types (A11): a cultural event is 7 days long. */
export const CULTURAL_DAYS = 7;

export const lengthDays = (e: Pick<LiveEvent, "starts_at" | "ends_at">) => {
  const d = (at(e.ends_at) - at(e.starts_at)) / DAY_MS;
  return Number.isFinite(d) && d > 0 ? Math.round(d * 10) / 10 : null;
};

/** "1 Jan – 7 Jan 2027" (end shown as its last instant's day). */
export const windowLabel = (e: Pick<LiveEvent, "starts_at" | "ends_at">) => {
  const a = at(e.starts_at);
  const b = at(e.ends_at);
  if (Number.isNaN(a) || Number.isNaN(b) || a >= b) return "—";
  return `${riyadhDay(a)} – ${riyadhDay(b - 1, true)}`;
};

export const STATUS_LABEL: Record<EventStatus, string> = {
  draft: "Draft",
  off: "Off",
  scheduled: "Scheduled",
  live: "Live",
  ended: "Ended",
};

/** Draft (not in the live version) / Off (switched off) / Scheduled / Live / Ended on the server clock. */
export const eventStatus = (e: LiveEvent, live: LiveEventsConfig | null, now: number): EventStatus => {
  const liveEvent = live?.events.find((x) => x.id === e.id);
  if (!liveEvent) return "draft";
  if (!liveEvent.enabled) return "off";
  if (now < at(liveEvent.starts_at)) return "scheduled";
  if (now < at(liveEvent.ends_at)) return "live";
  return "ended";
};

/** The board's "Rewards" column. */
export const rewardsLabel = (e: LiveEvent, cfg: LiveEventsConfig) => {
  switch (e.template) {
    case "lxp_boost":
      return "2× LXP; never RXP, RC or BPXP";
    case "cultural":
      return "7-day login calendar: 100 RC, 150 RC, cosmetics, Rare on Day 7";
    case "store_offer":
      return `Event Set ${e.set?.bundle_id ?? "—"} · DSC-004 · ${e.set?.depth_pct ?? EVENT_SET_DEPTH_DEFAULT}% off${
        cfg.event_sets_enabled ? "" : " (paused at launch)"
      }`;
    case "event_missions":
      return `${e.missions.length} mission${e.missions.length === 1 ? "" : "s"} · event cosmetics, mission BPXP`;
  }
};

/** The `live_events` payload with `ev` saved (replacing `originalId` when editing). */
export const withEvent = (cfg: LiveEventsConfig, ev: LiveEvent, originalId: string | null): LiveEventsConfig => {
  const events = cfg.events.filter((x) => x.id !== (originalId ?? ev.id));
  const index = originalId ? cfg.events.findIndex((x) => x.id === originalId) : -1;
  if (index >= 0) events.splice(index, 0, ev);
  else events.push(ev);
  return { ...cfg, events };
};

/** Event ids the draft adds, changes or removes compared with the live version. */
export const changedEventIds = (draft: LiveEventsConfig, live: LiveEventsConfig | null) => {
  const before = new Map((live?.events ?? []).map((e) => [e.id, JSON.stringify(e)]));
  const after = new Map(draft.events.map((e) => [e.id, JSON.stringify(e)]));
  const out: string[] = [];
  for (const [id, json] of after) if (before.get(id) !== json) out.push(id);
  for (const id of before.keys()) if (!after.has(id)) out.push(id);
  return out;
};

/** A new event of `template` (dates: the next Riyadh midnight + 7 days; the editor changes them). */
export const blankEvent = (template: LiveEventTemplate, cfg: LiveEventsConfig, now: number): LiveEvent => {
  const start = Math.ceil((now + RIYADH_MS) / DAY_MS) * DAY_MS - RIYADH_MS;
  let n = cfg.events.length + 1;
  while (cfg.events.some((e) => e.id === `${template}_${n}`)) n += 1;
  return {
    id: `${template}_${n}`,
    template,
    enabled: true,
    name: { en: "", ar: null },
    theme: "",
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + (template === "lxp_boost" ? 2 : 7) * DAY_MS).toISOString(),
    calendar:
      template === "cultural"
        ? { items: { day2: null, day3: null, day5: null, day6: null, day7: null } }
        : null,
    missions: [],
    set: template === "store_offer" ? { bundle_id: "", items: [], depth_pct: EVENT_SET_DEPTH_DEFAULT } : null,
  };
};

/**
 * Overlap limits between enabled events, as DriftGame's `overlapIssues`:
 * Live Events #4–5 (1 cultural + 1 boost at once), Discount Engine #22
 * (2 Event Sets). Returns id → the ids it clashes with.
 */
export const overlapClashes = (events: readonly LiveEvent[]) => {
  const cap: Partial<Record<LiveEventTemplate, number>> = { cultural: 1, lxp_boost: 1, store_offer: MAX_BUNDLES_LIVE };
  const out = new Map<string, string[]>();
  for (const e of events) {
    const max = cap[e.template];
    if (!e.enabled || max === undefined) continue;
    const t = at(e.starts_at);
    const live = events.filter(
      (o) => o.enabled && o.template === e.template && at(o.starts_at) <= t && t < at(o.ends_at),
    );
    if (live.length > max) out.set(e.id, live.filter((o) => o !== e).map((o) => o.id));
  }
  return out;
};

const overlaps = (a: Pick<LiveEvent, "starts_at" | "ends_at">, b: { from: string; to: string }) =>
  at(a.starts_at) < at(b.to) && at(b.from) < at(a.ends_at);

/** Problems that block Save draft (DriftGame would reject them). */
export const validateEvent = (
  e: LiveEvent,
  cfg: LiveEventsConfig,
  originalId: string | null,
  catalog: ReadonlyMap<string, CatalogItem>,
  catalogLoaded: boolean,
): string[] => {
  const out: string[] = [];
  const known = (code: string) => !catalogLoaded || catalog.has(code);
  if (!EVENT_ID.test(e.id)) out.push("Event ID: 1–40 of a–z, 0–9, _ or -");
  if (e.id !== originalId && cfg.events.some((x) => x.id === e.id)) out.push(`Event ID ${e.id} is taken`);
  if (!e.name.en.trim()) out.push("Name · English is empty");
  if (!THEME.test(e.theme)) out.push("Theme: 1–32 of a–z, 0–9 or _ (e.g. ramadan)");
  if (Number.isNaN(at(e.starts_at)) || Number.isNaN(at(e.ends_at))) out.push("Start and End are needed");
  else if (at(e.starts_at) >= at(e.ends_at)) out.push("Start must be before End");
  if (e.template === "cultural" && e.calendar) {
    for (const day of CALENDAR_ITEM_DAYS) {
      const code = e.calendar.items[day];
      if (code && (!ITEM_CODE.test(code) || !known(code))) out.push(`Login calendar ${day}: ${code} is not in the catalog`);
    }
    // Live Events #12 (A11): days 2, 3, 5, 6 one Common each from the event set; Day 7 a Rare.
    for (const day of ["day2", "day3", "day5", "day6"] as const) {
      const item = e.calendar.items[day] ? catalog.get(e.calendar.items[day]!) : undefined;
      if (item?.rarity && item.rarity.toLowerCase() !== "common")
        out.push(`Day ${day.slice(3)} is a Common cosmetic from the event set (Live Events #12)`);
    }
    const d7 = e.calendar.items.day7 ? catalog.get(e.calendar.items.day7) : undefined;
    if (d7 && d7.rarity && d7.rarity.toLowerCase() !== "rare") out.push("Day 7 is a Rare cosmetic (Live Events · Event Types)");
  }
  // Live Events · Event Types (A11): a cultural event lasts 7 days, matching the login calendar.
  if (e.template === "cultural" && lengthDays(e) !== null && lengthDays(e) !== CULTURAL_DAYS)
    out.push(`A cultural event lasts ${CULTURAL_DAYS} days, matching the login calendar (Live Events · Event Types)`);
  if (e.template === "store_offer" && originalId === null && !cfg.event_sets_enabled)
    out.push("Event Sets are paused at launch (Discount Engine #5): no new store offer");
  if (e.template === "store_offer") {
    const set = e.set;
    if (!set) out.push("A limited-time store offer needs its Event Set");
    else {
      if (!BUNDLE_ID.test(set.bundle_id)) out.push("Bundle ID: BND-### (permanent, Discount Engine #23)");
      if (set.items.length < SET_ITEMS_MIN || set.items.length > SET_ITEMS_MAX)
        out.push(`Event Set: ${SET_ITEMS_MIN}–${SET_ITEMS_MAX} items`);
      if (new Set(set.items).size !== set.items.length) out.push("Event Set items repeat");
      for (const code of set.items)
        if (!ITEM_CODE.test(code) || !known(code)) out.push(`Event Set: ${code || "(empty)"} is not in the catalog`);
      if (set.depth_pct < EVENT_SET_DEPTH_MIN || set.depth_pct > EVENT_SET_DEPTH_MAX)
        out.push(`Depth: ${EVENT_SET_DEPTH_MIN}–${EVENT_SET_DEPTH_MAX}% (DSC-004)`);
    }
  }
  if (e.template === "event_missions") {
    if (e.missions.length === 0) out.push("An event-missions event needs at least one mission");
    if (e.missions.length > MAX_MISSIONS) out.push(`At most ${MAX_MISSIONS} missions`);
    const ids = new Set<string>();
    e.missions.forEach((m, i) => {
      const label = `Mission ${i + 1}`;
      if (!MISSION_ID.test(m.id)) out.push(`${label}: ID 1–32 of a–z, 0–9 or _`);
      if (ids.has(m.id)) out.push(`${label}: duplicate ID ${m.id}`);
      ids.add(m.id);
      if (!m.text.en.trim()) out.push(`${label}: text is empty`);
      if (m.target < 1) out.push(`${label}: target must be at least 1`);
      if (m.item && (!ITEM_CODE.test(m.item) || !known(m.item))) out.push(`${label}: ${m.item} is not in the catalog`);
    });
  }
  return out;
};

export type Check = { tone: "ok" | "warn" | "info"; text: string };

/** The board's Checks panel (ADM-10b) for `e` inside the payload `next`. */
export const eventChecks = (
  e: LiveEvent,
  next: LiveEventsConfig,
  windows: readonly SeasonWindow[],
  calendar: CalendarWindowsConfig | null,
): Check[] => {
  const checks: Check[] = [];
  const season = seasonOfEvent(e, windows);
  if (windows.length === 0) {
    checks.push({ tone: "warn", text: "Season calendar did not load: season boundary not checked" });
  } else if (insideOneSeason(e, windows) && season) {
    checks.push({ tone: "ok", text: `Inside one season (${season.label}, ends by ${riyadhDay(season.to - 1, true)})` });
  } else {
    checks.push({
      tone: "warn",
      text: season
        ? `Crosses the season boundary: must end by ${riyadhDay(season.to - 1, true)} (Live Events #1)`
        : "Starts outside every season in the Season calendar (Live Events #1)",
    });
  }
  // The map is keyed by the event whose start sees the clash; look both ways.
  const clashes = overlapClashes(next.events);
  const ids = new Set(clashes.get(e.id) ?? []);
  for (const [id, others] of clashes) if (others.includes(e.id)) ids.add(id);
  const clash = ids.size > 0 ? [...ids] : undefined;
  const what =
    e.template === "cultural"
      ? "No other cultural event live in the window"
      : e.template === "lxp_boost"
        ? "No other LXP Boost weekend live in the window"
        : e.template === "store_offer"
          ? `At most ${MAX_BUNDLES_LIVE} Event Sets live at once`
          : null;
  if (what) {
    checks.push(
      clash && e.enabled
        ? { tone: "warn", text: `${what}: clashes with ${clash.join(", ")}` }
        : { tone: "ok", text: what },
    );
  }
  checks.push({ tone: "ok", text: "Existing rewards only: RC, cosmetics, mission BPXP" });
  if (e.template === "lxp_boost") {
    checks.push({ tone: "info", text: "Does not stack with the Daily Reward LXP boost: the higher applies" });
  }
  if (e.template === "store_offer" && !next.event_sets_enabled) {
    checks.push({ tone: "warn", text: "Event Sets are paused at launch (Discount Engine #5): not offered" });
  }
  if (e.template === "cultural" || e.template === "event_missions") {
    checks.push({ tone: "info", text: "Event-exclusive cosmetics are vaulted for good after the event" });
    // Live Events #13 (A11).
    checks.push({ tone: "info", text: "Prosperity Index applies to event-mission RC; login RC (100 / 150) is fixed" });
  }
  const freezes = [
    ...(calendar?.ramadan ? [{ label: "Ramadan", from: calendar.ramadan.from, to: calendar.ramadan.to }] : []),
    ...(calendar?.freeze_windows ?? []),
  ].filter((w) => overlaps(e, w));
  if (freezes.length > 0) {
    checks.push({
      tone: "info",
      text: `A/B freeze (${freezes.map((w) => w.label).join(", ")}): no economy or pricing tests in this window`,
    });
  } else if (calendar?.ramadan) {
    // 10b board: the freeze line is always listed once the calendar has a Ramadan window (LO-G6).
    checks.push({ tone: "info", text: "A/B freeze: no economy or pricing tests in Ramadan" });
  }
  return checks;
};

/** Lobby popups (ADM-07) that point at this event. */
export const popupsFor = (id: string, popups: PopupsConfig | null) =>
  (popups?.items ?? []).filter((p) => p.target.kind === "event" && p.target.ref === id);

/** Store offers / event missions running in the same window (board "Linked"). */
export const linkedEvents = (e: LiveEvent, cfg: LiveEventsConfig, template: LiveEventTemplate) =>
  cfg.events.filter((o) => o.id !== e.id && o.template === template && overlaps(e, { from: o.starts_at, to: o.ends_at }));

export const templateLabel = (t: LiveEventTemplate) => TEMPLATE_LABEL[t];
