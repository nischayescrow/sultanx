import { AssetType } from '../../assetData/schemas/assetData.schema';
import { CATALOG, type CatalogItem } from '../../catalog/catalog.data';

/**
 * M17 · Store calendar (Store Design #5–8, #13, #21; Surfacing #23).
 *
 * - A drop opens every Thursday 8 PM GST (UTC+4) and runs a 7-day window.
 * - Each drop is one themed car with its full kit; Drop 01 is the launch
 *   line-up (Desert Stallion, 3 sellable themes + the free starter).
 * - Drop 01 goes live at soft launch (1 Jan 2027, a Friday); weekly Thursday
 *   drops start 7 Jan with Drop 02, Stallion Gold (Store Design #21; Content
 *   Plan › Year-1 Drop Calendar W2; Store Catalog CAR-005 Release 07 Jan
 *   2027; BF33, Ashish §57 #1). The launch drop is the only one off the
 *   weekly slot. A drop's window ends when the next drop opens (Drop 01:
 *   Fri 1 Jan → Thu 7 Jan 8 PM GST).
 * - The drop DATE lives here and in `store.drops`; the drop HOUR is
 *   `store.drop_hour_gst`, and EX-011 (BF26) moves only the hour per
 *   country for the test drops, by drop id.
 * - The drop number is internal (`DROP-01` …); players see the name only.
 * - Cars are released from their drop; a car in no drop is never shown.
 * - Standalone accessories are released with the launch drop unless a drop
 *   lists them (a new standalone accessory debuts in the Souk Spotlight).
 *
 * All times are server instants; GST is fixed UTC+4 (no daylight saving).
 */

export const GST_OFFSET_MS = 4 * 3_600_000;
export const DAY_MS = 86_400_000;
export const DROP_WINDOW_DAYS = 7;

/**
 * Soft launch: 1 Jan 2027 00:00 Asia/Riyadh, the Season 1 start (Store
 * Design #21, GTM Launch Calendar). Drop 01 goes live then. The Store
 * Catalog sheet still says Drop 01 = 7 Jan; Store Design #21 wins (Ashish
 * §56 #2).
 */
export const SOFT_LAUNCH_AT = '2026-12-31T21:00:00.000Z';

/**
 * BF80 · Store Design #9 / #13: a Thursday that runs ONE earlier car instead of
 * a new one ("a week is never skipped"). `car_of_week` = the launch-month label
 * 'Car of the week' (a Drop 01 car, in the GST month of the first drop);
 * `redrop` = 'RE-DROP · [name]' (a car from any earlier drop, after that
 * month). A missing mark is a normal drop. The field is `featured` (store
 * schema, DropDef, the Store answer, ADM-11).
 */
export const FEATURED_KINDS = ['car_of_week', 'redrop'] as const;
export type FeaturedKind = (typeof FEATURED_KINDS)[number];

/** True when the drop runs an earlier car (no new car, no NEW tag, no debut). */
export const isFeaturedDrop = (
  d: Pick<DropDef, 'featured'> | null | undefined,
) => Boolean(d?.featured);

export interface DropDef {
  /** Internal drop id (admin, calendar, analytics), never shown. */
  id: string;
  /** Shown name ('THIS THURSDAY'S DROP · STALLION GOLD'). */
  name: string;
  /** Themed cars of the drop; the first is the debut (headline) car. */
  cars: string[];
  /** Standalone accessories debuting with the drop (Souk Spotlight). */
  accessories: string[];
  /** Opening instant (Thursday 8 PM GST by default). */
  at: string;
  /**
   * BF80: set when the week runs ONE earlier car (cars = [that car], no
   * accessories) instead of a new drop. Missing / null = a normal drop.
   */
  featured?: FeaturedKind | null;
}

export interface RedropDef {
  id: string;
  /** Shown as 'RE-DROP · [name]' (no number). */
  name: string;
  /** Opens with that week's car drop (never replacing it). */
  at: string;
  /** 3–5 most-voted Archive items (live ops picks; veto moves to next month). */
  items: string[];
}

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

/** 'Drop 01 · 01 Jan 2027 (soft launch)' / '07 Jan 2027' → '2027-01-01'. */
export function parseReleaseDay(release: string | null): string | null {
  if (!release) return null;
  const m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(release);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  if (month === undefined) return null;
  const d = new Date(Date.UTC(Number(m[3]), month, Number(m[1])));
  return d.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` at `hourGst`:00 GST as an instant. */
export function gstInstant(day: string, hourGst: number): Date {
  const [y, mo, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d, hourGst) - GST_OFFSET_MS);
}

/** Weekday (0 = Sunday) and hour of an instant in GST. */
export function gstWeekdayHour(at: Date): { weekday: number; hour: number } {
  const g = new Date(at.getTime() + GST_OFFSET_MS);
  return { weekday: g.getUTCDay(), hour: g.getUTCHours() };
}

/** The latest weekly opening (weekday + hour GST) at or before `now`. */
export function weekStartGst(
  now: Date,
  weekday: number,
  hourGst: number,
): Date {
  const g = new Date(now.getTime() + GST_OFFSET_MS);
  const back = (g.getUTCDay() - weekday + 7) % 7;
  let start = Date.UTC(
    g.getUTCFullYear(),
    g.getUTCMonth(),
    g.getUTCDate() - back,
    hourGst,
  );
  if (start > g.getTime()) start -= 7 * DAY_MS;
  return new Date(start - GST_OFFSET_MS);
}

const sellableStoreCar = (item: CatalogItem) =>
  item.type === AssetType.CAR_SKIN &&
  item.source === 'store' &&
  !item.neverSold &&
  (item.priceRc !== null || item.priceRg !== null);

/**
 * The Year-1 drop calendar from the catalog release dates (Store Catalog ›
 * Cars 'Release' = Content Plan · Year-1 Drop Calendar). One drop per date.
 * Headline: the car released '(… debut)' or the only car of the date; the
 * launch line-up (several cars, no headline) leads with its highest rarity
 * and is named after the car body (Store Design #21). Live ops overrides it
 * with the `store.drops` config.
 */
export function defaultDrops(
  items: readonly CatalogItem[] = CATALOG.items,
  hourGst = 20,
  launchAt: string = SOFT_LAUNCH_AT,
): DropDef[] {
  const byDay = new Map<string, CatalogItem[]>();
  for (const item of items) {
    if (!sellableStoreCar(item)) continue;
    const day = parseReleaseDay(item.release);
    if (!day) continue;
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  const rank = ['common', 'rare', 'epic', 'legendary', 'royal'];
  const models = new Map(
    items
      .filter((i) => i.type === AssetType.CAR_MODEL)
      .map((i) => [i.code, i.name]),
  );
  return [...byDay.keys()].sort().map((day, i) => {
    const cars = byDay.get(day)!;
    const debut = cars.find(
      (c) =>
        /debut\)/i.test(c.release ?? '') &&
        !/with debut/i.test(c.release ?? ''),
    );
    const ordered = [...cars].sort((a, b) => {
      if (a === debut) return -1;
      if (b === debut) return 1;
      return rank.indexOf(b.rarity ?? '') - rank.indexOf(a.rarity ?? '');
    });
    const headline = ordered[0];
    const launch = !debut && cars.length > 1;
    // Store Design #21: the launch line-up goes live at soft launch.
    const lineUp =
      i === 0 && cars.some((c) => /\((soft )?launch\)/i.test(c.release ?? ''));
    return {
      id: `DROP-${String(i + 1).padStart(2, '0')}`,
      name: launch
        ? (models.get(headline.modelCode ?? '') ?? headline.name)
        : headline.name,
      cars: ordered.map((c) => c.code),
      accessories: [],
      at: lineUp ? launchAt : gstInstant(day, hourGst).toISOString(),
    };
  });
}

export type DropState = {
  drop: DropDef;
  opensAt: Date;
  endsAt: Date;
};

const ms = (iso: string) => Date.parse(iso);

/** Drops by opening time. */
export function sortedDrops(drops: readonly DropDef[]): DropDef[] {
  return [...drops].sort((a, b) => ms(a.at) - ms(b.at));
}

/**
 * When a drop's window ends with no next drop planned: 7 days on, at a drop
 * slot. A drop on the slot ends 7 days later; a launch drop off the slot
 * runs on to the slot after its 7 days. `currentDrop` ends it earlier when
 * the next drop opens first (Drop 01 → Drop 02, Thu 7 Jan; BF33).
 */
export function dropEndsAt(at: Date, weekday = 4, hourGst = 20): Date {
  const minEnd = at.getTime() + DROP_WINDOW_DAYS * DAY_MS;
  const slot = weekStartGst(new Date(minEnd), weekday, hourGst).getTime();
  return new Date(slot >= minEnd ? slot : slot + 7 * DAY_MS);
}

/**
 * The drop whose window holds `now`, else null. The window ends at the
 * earlier of its 7-day slot end and the next drop's opening (BF33: Drop 01,
 * live at soft launch Fri 1 Jan, ends when Drop 02 opens Thu 7 Jan 8 PM GST,
 * or at a country's EX-011 hour).
 */
export function currentDrop(
  drops: readonly DropDef[],
  now: Date,
  weekday = 4,
  hourGst = 20,
): DropState | null {
  const t = now.getTime();
  const sorted = sortedDrops(drops);
  const open = sorted.filter((d) => ms(d.at) <= t);
  const last = open[open.length - 1];
  if (!last) return null;
  const following = sorted.find((d) => ms(d.at) > ms(last.at));
  const endsAt = Math.min(
    dropEndsAt(new Date(ms(last.at)), weekday, hourGst).getTime(),
    following ? ms(following.at) : Infinity,
  );
  return t < endsAt
    ? { drop: last, opensAt: new Date(ms(last.at)), endsAt: new Date(endsAt) }
    : null;
}

/** The next drop after `now`, else null. */
export function nextDrop(drops: readonly DropDef[], now: Date): DropDef | null {
  return sortedDrops(drops).find((d) => ms(d.at) > now.getTime()) ?? null;
}

/**
 * Release instant per item id: cars from their drop; standalone accessories
 * from the drop that lists them, else the first drop (launch).
 */
export function releaseMap(drops: readonly DropDef[]): {
  cars: Map<string, Date>;
  accessories: Map<string, Date>;
  launch: Date | null;
} {
  const cars = new Map<string, Date>();
  const accessories = new Map<string, Date>();
  // BF80: a repeat drop never moves a car's release date (first release wins).
  const list = sortedDrops(drops).filter((d) => !d.featured);
  for (const d of list) {
    for (const c of d.cars) if (!cars.has(c)) cars.set(c, new Date(ms(d.at)));
    for (const a of d.accessories) {
      if (!accessories.has(a)) accessories.set(a, new Date(ms(d.at)));
    }
  }
  return {
    cars,
    accessories,
    launch: list.length ? new Date(ms(list[0].at)) : null,
  };
}

/** The re-drop whose 7-day week holds `now` (BACK tag, Featured band), else null. */
export function currentRedrop(
  redrops: readonly RedropDef[],
  now: Date,
): { redrop: RedropDef; endsAt: Date } | null {
  const t = now.getTime();
  const open = [...redrops]
    .filter((r) => ms(r.at) <= t && t < ms(r.at) + DROP_WINDOW_DAYS * DAY_MS)
    .sort((a, b) => ms(b.at) - ms(a.at));
  return open[0]
    ? {
        redrop: open[0],
        endsAt: new Date(ms(open[0].at) + DROP_WINDOW_DAYS * DAY_MS),
      }
    : null;
}

/** Store Design #13: the Re-Drop goes live on the 3rd drop weekday of the month. */
export const REDROP_WEEK_OF_MONTH = 3;

/**
 * BF18 · Store Design #13 (GDD 2026-11-26, Ashish §30 #11): the Re-Drop
 * instant of a GST month = the 3rd drop weekday (Thursday) of that month at
 * the drop hour, alongside that week's car drop. `month0` is 0-based.
 */
export function redropSlot(
  year: number,
  month0: number,
  weekday = 4,
  hourGst = 20,
): Date {
  const first = new Date(Date.UTC(year, month0, 1)).getUTCDay();
  const day = 1 + ((weekday - first + 7) % 7) + (REDROP_WEEK_OF_MONTH - 1) * 7;
  return new Date(Date.UTC(year, month0, day, hourGst) - GST_OFFSET_MS);
}

/** The first Re-Drop slot after `now` (this GST month's, else next month's). */
export function nextRedropSlot(now: Date, weekday = 4, hourGst = 20): Date {
  const g = new Date(now.getTime() + GST_OFFSET_MS);
  const here = redropSlot(
    g.getUTCFullYear(),
    g.getUTCMonth(),
    weekday,
    hourGst,
  );
  if (here.getTime() > now.getTime()) return here;
  const y =
    g.getUTCMonth() === 11 ? g.getUTCFullYear() + 1 : g.getUTCFullYear();
  return redropSlot(y, (g.getUTCMonth() + 1) % 12, weekday, hourGst);
}

/**
 * Why a planned Re-Drop breaks the monthly slot, else null: it opens on the
 * 3rd drop weekday of its GST month at the drop hour, and its id names that
 * month (`RD-YYYY-MM`, one Re-Drop per month).
 */
export function redropSlotIssue(
  r: Pick<RedropDef, 'id' | 'at'>,
  weekday = 4,
  hourGst = 20,
): string | null {
  const at = new Date(r.at);
  const g = new Date(at.getTime() + GST_OFFSET_MS);
  const slot = redropSlot(
    g.getUTCFullYear(),
    g.getUTCMonth(),
    weekday,
    hourGst,
  );
  if (slot.getTime() !== at.getTime()) {
    return `${r.id} must open on the 3rd drop day of its month: ${slot.toISOString()}`;
  }
  const month = `${g.getUTCFullYear()}-${String(g.getUTCMonth() + 1).padStart(2, '0')}`;
  if (r.id !== `RD-${month}`)
    return `${r.id} opens in ${month}: id RD-${month}`;
  return null;
}

/**
 * The `store` write guard's Re-Drop part: every Re-Drop that is new or moved
 * (id or time differ from the live config) must sit on its monthly slot, and
 * no month holds two. Unchanged rows saved before BF18 are left alone.
 */
export function redropScheduleIssues(
  next: {
    drop_weekday: number;
    drop_hour_gst: number;
    redrops: readonly Pick<RedropDef, 'id' | 'at'>[];
  },
  current: { redrops: readonly Pick<RedropDef, 'id' | 'at'>[] } | null,
): { path: string; message: string }[] {
  const before = new Set(
    (current?.redrops ?? []).map((r) => `${r.id}@${ms(r.at)}`),
  );
  const issues: { path: string; message: string }[] = [];
  const months = new Map<string, string>();
  next.redrops.forEach((r, i) => {
    if (!before.has(`${r.id}@${ms(r.at)}`)) {
      const issue = redropSlotIssue(r, next.drop_weekday, next.drop_hour_gst);
      if (issue) issues.push({ path: `redrops.${i}.at`, message: issue });
    }
    const g = new Date(ms(r.at) + GST_OFFSET_MS);
    const month = `${g.getUTCFullYear()}-${g.getUTCMonth()}`;
    const other = months.get(month);
    if (other && other !== r.id) {
      issues.push({
        path: `redrops.${i}.id`,
        message: `${r.id} and ${other} are in the same month (one Re-Drop per month)`,
      });
    }
    months.set(month, r.id);
  });
  return issues;
}

/**
 * NT-013 'Your vote won · {item_name} is back in the Store this Thursday':
 * sent once the Re-Drop is in its own week (from Monday 00:00 GST before the
 * Thursday slot, or at once when planned later than that), never after it
 * opens (Notifications NT-013: expires on drop day).
 */
export function redropNoticeFrom(r: Pick<RedropDef, 'at'>): Date {
  const g = new Date(ms(r.at) + GST_OFFSET_MS);
  const back = (g.getUTCDay() + 6) % 7; // days since Monday (GST)
  return new Date(
    Date.UTC(g.getUTCFullYear(), g.getUTCMonth(), g.getUTCDate() - back) -
      GST_OFFSET_MS,
  );
}

/** The next planned re-drop after `now` ('Next Re-Drop · in [time]'), else null. */
export function nextRedrop(
  redrops: readonly RedropDef[],
  now: Date,
): RedropDef | null {
  return (
    [...redrops]
      .filter((r) => ms(r.at) > now.getTime())
      .sort((a, b) => ms(a.at) - ms(b.at))[0] ?? null
  );
}
