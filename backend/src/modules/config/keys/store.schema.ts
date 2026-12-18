import {
  AssetRarity,
  AssetType,
} from '@/modules/assetData/schemas/assetData.schema';
import * as z from 'zod';
import { CATALOG, CATALOG_BY_CODE } from '@/modules/catalog/catalog.data';
import { isSellable } from '@/modules/catalog/catalog.rules';
import {
  defaultDrops,
  GST_OFFSET_MS,
  gstWeekdayHour,
  FEATURED_KINDS,
} from '@/modules/store/front/store-calendar';

/**
 * `store` key (M17 · Store Design, Surfacing Engine, Discount Engine):
 * everything live ops plans for the store front, with no app update
 * (Surfacing #27, Discount Engine #33).
 *
 * - `drops`: the drop calendar, one season ahead (Store Design #5–9). Default
 *   = the Year-1 calendar from the catalog release dates.
 * - `pedestals`: per drop week, the Mirage (Car Grab) car and the 2 Curated
 *   picks of the Friday retro (Surfacing #6, #8); unset = engine fill.
 * - `surfacing`: slot counts, guarantee / due / repeat days, rest rule
 *   (Surfacing #27).
 * - `daily_deal`: depth (20–30 %) and per-day overrides (DSC-001).
 * - `sales`: Seasonal Sales (DSC-005; 3–5 days, 25–50 %).
 * - `redrops`: the monthly Re-Drops (Store Design #13; Surfacing #23–26).
 * - `redrop_vetoes`: Friday-retro vetoes for calendar fit, per GST month; a
 *   vetoed item tops next month's Re-Drop list (Surfacing #25).
 * - `souk_catalog_enabled`: the Accessories / Identity tabs switch, one
 *   config for both (Store Design #24, A/B-testable).
 * - `bundles_enabled`: the bundle switch (Car Set DSC-002, Event Set DSC-004).
 *   Bundles are PAUSED for launch (Discount Engine #5): off by default, the
 *   purchase pipeline refuses bundle SKUs (`BUNDLES_PAUSED`) and the client
 *   hides bundle cards (M24 LIV-05).
 * - `top_picks`: Catalog 'Top picks' order per player segment (Surfacing #30;
 *   ranking signals still open, Surfacing OI 4).
 * - `rentals`: Test Drive budget, rental prices, NT-015 lead time (G07).
 */

const CAR = /^CAR-\d{3}$/;
const ITEM = /^[A-Z]{3}-(\d{3}|S\d{2}|M\d{2})$/;

const carCode = z.string().regex(CAR, 'expected CAR-###');
const itemCode = z.string().regex(ITEM, 'expected an item id PREFIX-###');
const iso = z.iso.datetime();

/** RG catalog items a deal may touch (static part of Discount Engine #1–5). */
function staticDealIssue(code: string): string | null {
  const item = CATALOG_BY_CODE.get(code);
  if (!item) return `${code} is not in the catalog`;
  if (!isSellable(item)) return `${code} is never sold`;
  if (item.priceRg === null)
    return `${code} has no RG price (RC is never discounted)`;
  if (item.rarity === AssetRarity.ROYAL || item.limited) {
    return `${code} is Royal / Limited (never discounted)`;
  }
  if (item.earnedEdition)
    return `${code} is an Earned Edition (never discounted)`;
  return null;
}

/**
 * BF34a row 34 (Ashish 2026-11-30, Content Plan #3, Car Instance & Kit #5):
 * a drop is one themed car with its full kit, so a drop car whose kit is
 * short of its rarity's Kit Ladder, or whose kit pieces are not in the
 * catalog, blocks publishing.
 */
export function dropKitIssue(code: string): string | null {
  const car = CATALOG_BY_CODE.get(code);
  if (!car) return null; // reported as "not a store car"
  const want = CATALOG.kitLadder[car.rarity ?? '']?.length ?? 0;
  const kit = car.kit ?? [];
  const missing = kit.filter((k) => CATALOG_BY_CODE.get(k)?.carCode !== code);
  if (want === 0 || kit.length < want || missing.length > 0) {
    return `${code} has no full kit (${kit.length - missing.length}/${want} pieces): a drop is one themed car with its full kit`;
  }
  return null;
}

/**
 * BF34a row 34 (Store Design #13): Re-Drops go live on the 3rd Thursday of
 * the month at the drop hour (20:00 GST), alongside that week's new drop.
 */
export function isThirdDropWeekday(
  at: Date,
  weekday: number,
  hourGst: number,
): boolean {
  const wh = gstWeekdayHour(at);
  const g = new Date(at.getTime() + GST_OFFSET_MS);
  const day = g.getUTCDate();
  return (
    wh.weekday === weekday &&
    wh.hour === hourGst &&
    g.getUTCMinutes() === 0 &&
    day >= 15 &&
    day <= 21
  );
}

const dropSchema = z.strictObject({
  /** Internal id (DROP-01 …): admin, calendar, analytics; never shown. */
  id: z.string().regex(/^DROP-\d{2,3}$/, 'expected DROP-##'),
  name: z.string().min(1).max(40),
  /** First car = the debut car. */
  cars: z.array(carCode).min(1).max(4),
  accessories: z.array(itemCode).max(4),
  at: iso,
  /**
   * BF80 · Store Design #9: this Thursday runs ONE earlier car instead of a
   * new one ('RE-DROP · [name]' or, in January 2027, 'Car of the week').
   * Missing / null = a normal drop.
   */
  featured: z.enum(FEATURED_KINDS).nullish(),
});

/**
 * BF80 · Store Design #9 / #13 (Maulik §148): why a `featured` drop breaks the
 * rules, else []. Both kinds: exactly one car, no accessories, and that car
 * opened in an EARLIER normal drop (only a featured row may list a car again).
 * `car_of_week`: only in the GST month of the first drop (the launch month,
 * worked out from the calendar), and only with a Drop 01 car (the matching
 * rarity, Epic CAR-003 · Common CAR-002 · Rare CAR-004, is the admin's check).
 * `redrop`: only after that month, with a car from any earlier drop: not
 * voted, no rest needed. A car in the Archive goes Live again in ADM-15 first
 * (#13); the drop check below needs it Live like every other drop car.
 */
export function featuredDropIssues(
  d: {
    cars: string[];
    accessories: string[];
    at: string;
    featured?: string | null;
  },
  firstOpen: ReadonlyMap<string, number>,
  launchAt: number,
): string[] {
  if (!d.featured) return [];
  const out: string[] = [];
  if (d.cars.length !== 1) out.push('an earlier-car week has exactly one car');
  if (d.accessories.length > 0) {
    out.push('an earlier-car week has no accessories');
  }
  const gstMonth = (ms: number) =>
    new Date(ms + GST_OFFSET_MS).toISOString().slice(0, 7);
  const launchMonth = gstMonth(launchAt);
  const month = gstMonth(Date.parse(d.at));
  const car = d.cars[0];
  if (car !== undefined) {
    const first = firstOpen.get(car);
    if (first === undefined || first >= Date.parse(d.at)) {
      out.push(`${car} must be in an earlier drop`);
    }
    if (d.featured === 'car_of_week') {
      if (month !== launchMonth) {
        out.push(
          `Car of the week runs only in the launch month (${launchMonth}); later use the Re-Drop kind`,
        );
      }
      if (first !== launchAt) {
        out.push(
          `${car} is not a Drop 01 car (Car of the week uses Drop 01 cars)`,
        );
      }
    }
  }
  if (d.featured === 'redrop' && month <= launchMonth) {
    out.push(
      `a Re-Drop week runs only after the launch month (${launchMonth}); in the launch month use Car of the week`,
    );
  }
  return out;
}

const pedestalWeekSchema = z.strictObject({
  /** The drop opening that starts the week (Thursday 8 PM GST). */
  week_of: iso,
  mirage: carCode.nullable(),
  curated: z.array(carCode).max(2),
});

const saleSchema = z
  .strictObject({
    id: z.string().regex(/^SAL-\d{2}$/, 'expected SAL-##'),
    name: z.string().min(1).max(40),
    starts_at: iso,
    ends_at: iso,
    items: z
      .array(
        z.strictObject({
          item: z.union([itemCode, carCode]),
          /** Seasonal Sale depth 25–50 % (Discount Engine #6, #26). */
          pct: z.number().int().min(25).max(50),
        }),
      )
      .min(1)
      .max(200),
  })
  .superRefine((s, ctx) => {
    const days = (Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 86_400_000;
    if (!(days >= 3 && days <= 5)) {
      ctx.addIssue({
        code: 'custom',
        path: ['ends_at'],
        message: 'a Seasonal Sale runs 3–5 days (Discount Engine #25)',
      });
    }
    const seen = new Set<string>();
    s.items.forEach((row, i) => {
      if (seen.has(row.item)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i],
          message: `${row.item} is listed twice`,
        });
      }
      seen.add(row.item);
      const issue = staticDealIssue(row.item);
      if (issue)
        ctx.addIssue({ code: 'custom', path: ['items', i], message: issue });
    });
  });

/** One rarity's rental prices in RG: 1 / 3 / 7 real-time days (Car Trial #6). */
const rentPricesSchema = z
  .strictObject({
    d1: z.number().int().min(1).max(100_000),
    d3: z.number().int().min(1).max(100_000),
    d7: z.number().int().min(1).max(100_000),
  })
  .refine((p) => p.d1 < p.d3 && p.d3 < p.d7, {
    message: 'a longer term costs more (d1 < d3 < d7)',
  });

/**
 * `rentals` (G07 · Car Trial & Rental):
 * - `test_drive_minutes`: the free Test Drive budget per car, counted only
 *   while driving, split over any number of drives (Ashish 2026-10-22, O1).
 * - `prices`: RG per term and rarity (Rental Prices sheet; ≈ 5 / 12 / 20–22 %
 *   of the list price). Rentals are never discounted (Discount Engine #5).
 *   Rare cars are never rented (Car Trial #4), so only Epic+ rows exist.
 * - `expiring_hours`: NT-015 'Keep your build' lead time: 7-day rentals
 *   `long`, 1- and 3-day rentals `short` (Notifications NT-015).
 */
const rentalsSchema = z.strictObject({
  test_drive_minutes: z.number().int().min(1).max(60),
  prices: z.strictObject({
    epic: rentPricesSchema,
    legendary: rentPricesSchema,
    royal: rentPricesSchema,
  }),
  expiring_hours: z.strictObject({
    long: z.number().int().min(1).max(72),
    short: z.number().int().min(1).max(24),
  }),
});

export const RENTALS_DEFAULTS: z.infer<typeof rentalsSchema> = {
  test_drive_minutes: 10,
  prices: {
    epic: { d1: 150, d3: 360, d7: 650 },
    legendary: { d1: 300, d3: 720, d7: 1300 },
    royal: { d1: 500, d3: 1200, d7: 2100 },
  },
  expiring_hours: { long: 24, short: 6 },
};

const redropSchema = z.strictObject({
  id: z.string().regex(/^RD-\d{4}-\d{2}$/, 'expected RD-YYYY-MM'),
  name: z.string().min(1).max(40),
  at: iso,
  /** 3–5 most-voted Archive items (Surfacing #24). */
  items: z
    .array(z.union([itemCode, carCode]))
    .min(3)
    .max(5),
});

export const storeSchema = z
  .strictObject({
    /** Weekly drop time: Thursday (4) 8 PM GST (Store Design #5). */
    drop_weekday: z.number().int().min(0).max(6),
    drop_hour_gst: z.number().int().min(0).max(23),
    drops: z.array(dropSchema).max(120),
    pedestals: z.array(pedestalWeekSchema).max(120),
    surfacing: z.strictObject({
      guarantee_days: z.number().int().min(7).max(60),
      due_days: z.number().int().min(1).max(60),
      strip_refresh_days: z.number().int().min(1).max(14),
      strip_min: z.number().int().min(1).max(12),
      strip_max: z.number().int().min(1).max(12),
      /** Strip shown only from this many active cars (4 + 4 + 1). */
      strip_from_cars: z.number().int().min(1).max(60),
      strip_no_repeat_days: z.number().int().min(0).max(30),
      car_pool_cap: z.number().int().min(1).max(200),
      souk_shared: z.number().int().min(1).max(12),
      souk_for_you: z.number().int().min(0).max(4),
      souk_rc_min: z.number().int().min(0).max(12),
      souk_no_repeat_days: z.number().int().min(0).max(30),
      souk_max_per_category: z.number().int().min(1).max(12),
      souk_max_legendary_plus: z.number().int().min(0).max(12),
      souk_min_common_rare: z.number().int().min(0).max(12),
      accessory_pool_cap: z.number().int().min(1).max(1000),
      debut_fallback_weeks: z.number().int().min(0).max(52),
      curated_rest_weeks: z.number().int().min(0).max(52),
      for_you_view_days: z.number().int().min(1).max(60),
      rest_bottom_pct: z.number().int().min(1).max(50),
      rest_cycles: z.number().int().min(1).max(6),
      rest_min_days: z.number().int().min(1).max(365),
      rest_protect_days: z.number().int().min(0).max(365),
      redrop_due_days: z.number().int().min(0).max(30),
    }),
    daily_deal: z.strictObject({
      enabled: z.boolean(),
      /** Daily Deal depth band 20–30 % (Discount Engine #6, #14). */
      depth_pct: z.number().int().min(20).max(30),
      overrides: z
        .array(
          z.strictObject({
            /** Riyadh day `YYYY-MM-DD` (the shelf refresh day). */
            day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            item: z.union([itemCode, carCode]),
            depth_pct: z.number().int().min(20).max(30),
          }),
        )
        .max(400),
    }),
    sales: z.array(saleSchema).max(12),
    redrops: z.array(redropSchema).max(24),
    /** Surfacing #25; a saved payload without it reads none. */
    redrop_vetoes: z
      .array(
        z.strictObject({
          /** GST month `YYYY-MM` the veto was made in. */
          month: z.string().regex(/^\d{4}-\d{2}$/),
          item: z.union([itemCode, carCode]),
        }),
      )
      .max(120)
      .default([]),
    souk_catalog_enabled: z.boolean(),
    /** Paused for launch (Discount Engine #5); a saved payload without it reads off. */
    bundles_enabled: z.boolean().default(false),
    /** G07; a saved payload without it reads the GDD defaults. */
    rentals: rentalsSchema.default(RENTALS_DEFAULTS),
    top_picks: z
      .array(
        z.strictObject({
          segment: z.string().min(1).max(40),
          order: z.array(carCode).max(200),
        }),
      )
      .max(20),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.surfacing.strip_min > cfg.surfacing.strip_max) {
      ctx.addIssue({
        code: 'custom',
        path: ['surfacing', 'strip_min'],
        message: 'strip_min must not be above strip_max',
      });
    }
    const ids = new Set<string>();
    const cars = new Set<string>();
    // Store Design #21: the launch drop (the earliest) goes live at soft
    // launch, which need not be the drop weekday / hour; every other drop is.
    const launchAt = Math.min(...cfg.drops.map((d) => Date.parse(d.at)));
    // BF80: when each car first opened in a normal (new-car) drop.
    const firstOpen = new Map<string, number>();
    for (const d of cfg.drops) {
      if (d.featured) continue;
      for (const c of d.cars) {
        const at = Date.parse(d.at);
        if (at < (firstOpen.get(c) ?? Infinity)) firstOpen.set(c, at);
      }
    }
    cfg.drops.forEach((d, i) => {
      if (ids.has(d.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['drops', i, 'id'],
          message: `${d.id} is listed twice`,
        });
      }
      ids.add(d.id);
      const wh = gstWeekdayHour(new Date(d.at));
      if (
        Date.parse(d.at) !== launchAt &&
        (wh.weekday !== cfg.drop_weekday || wh.hour !== cfg.drop_hour_gst)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['drops', i, 'at'],
          message:
            'a drop opens on the drop weekday and hour (GST); only the launch drop may open at soft launch',
        });
      }
      d.cars.forEach((c, j) => {
        const item = CATALOG_BY_CODE.get(c);
        if (
          !item ||
          item.type !== AssetType.CAR_SKIN ||
          item.source !== 'store' ||
          !isSellable(item)
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['drops', i, 'cars', j],
            message: `${c} is not a store car (member, Battle Pass and starter cars are never sold)`,
          });
        }
        if (!d.featured && cars.has(c)) {
          ctx.addIssue({
            code: 'custom',
            path: ['drops', i, 'cars', j],
            message: `${c} is in two drops`,
          });
        }
        if (!d.featured) cars.add(c);
        const kitIssue = dropKitIssue(c);
        if (kitIssue) {
          ctx.addIssue({
            code: 'custom',
            path: ['drops', i, 'cars', j],
            message: kitIssue,
          });
        }
      });
      if (d.featured) {
        for (const message of featuredDropIssues(d, firstOpen, launchAt)) {
          ctx.addIssue({
            code: 'custom',
            path: ['drops', i, 'featured'],
            message,
          });
        }
      }
      d.accessories.forEach((a, j) => {
        const item = CATALOG_BY_CODE.get(a);
        if (!item || !isSellable(item) || item.type === AssetType.CAR_SKIN) {
          ctx.addIssue({
            code: 'custom',
            path: ['drops', i, 'accessories', j],
            message: `${a} is not a sellable standalone item`,
          });
        }
      });
    });
    cfg.daily_deal.overrides.forEach((o, i) => {
      const issue = staticDealIssue(o.item);
      if (issue) {
        ctx.addIssue({
          code: 'custom',
          path: ['daily_deal', 'overrides', i, 'item'],
          message: issue,
        });
      }
    });
    cfg.redrops.forEach((r, i) => {
      if (
        !isThirdDropWeekday(new Date(r.at), cfg.drop_weekday, cfg.drop_hour_gst)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['redrops', i, 'at'],
          message:
            "a Re-Drop goes live on the 3rd drop weekday of the month at the drop hour (GST), alongside that week's new drop",
        });
      }
      r.items.forEach((code, j) => {
        const item = CATALOG_BY_CODE.get(code);
        // BF33 · Store Design #13: an item Archived in ADM-15 is an Archive
        // item, and a Re-Drop is the only way it goes Live again.
        const back =
          item && item.lifecycle === 'archived'
            ? { ...item, lifecycle: 'live' as const }
            : item;
        if (!back || !isSellable(back)) {
          ctx.addIssue({
            code: 'custom',
            path: ['redrops', i, 'items', j],
            message: `${code} is never sold (permanent exits never return)`,
          });
        }
      });
    });
  });

export type StoreConfig = z.infer<typeof storeSchema>;

export const STORE_DEFAULTS: StoreConfig = {
  drop_weekday: 4,
  drop_hour_gst: 20,
  drops: defaultDrops(),
  pedestals: [],
  surfacing: {
    guarantee_days: 21,
    due_days: 18,
    strip_refresh_days: 3,
    strip_min: 4,
    strip_max: 8,
    strip_from_cars: 9,
    strip_no_repeat_days: 9,
    car_pool_cap: 48,
    souk_shared: 6,
    souk_for_you: 2,
    souk_rc_min: 2,
    souk_no_repeat_days: 5,
    souk_max_per_category: 2,
    souk_max_legendary_plus: 2,
    souk_min_common_rare: 1,
    accessory_pool_cap: 100,
    debut_fallback_weeks: 4,
    curated_rest_weeks: 6,
    for_you_view_days: 7,
    rest_bottom_pct: 15,
    rest_cycles: 2,
    rest_min_days: 60,
    rest_protect_days: 42,
    redrop_due_days: 7,
  },
  daily_deal: { enabled: true, depth_pct: 25, overrides: [] },
  sales: [],
  redrops: [],
  redrop_vetoes: [],
  souk_catalog_enabled: true,
  bundles_enabled: false,
  rentals: RENTALS_DEFAULTS,
  top_picks: [],
};
