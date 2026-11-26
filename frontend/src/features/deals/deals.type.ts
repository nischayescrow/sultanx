/**
 * ADM-12 Deals and bundles (M26): the deal parts of the DriftGame `store` key
 * and the game's deal reads. Discount Engine: RG only, same for everyone;
 * Daily Deal 20–30 %, Seasonal Sale 25–50 % (3–5 days); Bilkesh signs off
 * items and depth (LEAD approval on any deal change, #32).
 */

export const STORE_KEY = "store";

export type DailyDealOverride = {
  day: string;
  item: string;
  depth_pct: number;
};

export type SaleRow = { item: string; pct: number };

export type SeasonalSale = {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string;
  items: SaleRow[];
};

/** The `store` fields this page edits; the rest of the payload is kept as it is. */
export type StoreDealsConfig = {
  daily_deal: {
    enabled: boolean;
    depth_pct: number;
    overrides: DailyDealOverride[];
  };
  sales: SeasonalSale[];
  bundles_enabled: boolean;
  [rest: string]: unknown;
};

export type DealInstrument = "daily_deal" | "seasonal_sale";

export type DealCheckQuery = {
  item: string;
  instrument: DealInstrument;
  pct: number;
  day?: string;
  startsAt?: string;
  endsAt?: string;
  sale?: string;
  others?: number;
};

export type StoreDealRow = {
  itemCode: string;
  pct: number;
  listRg: number | null;
  priceRg: number | null;
};

export type StoreDealsOverview = {
  now: string;
  day: string;
  rgCatalog: number;
  onDeal: number;
  sharePct: number;
  shareCapPct: number;
  dailyDeal: (StoreDealRow & { endsAt: string }) | null;
  sale: {
    id: string;
    name: string;
    endsAt: string;
    items: StoreDealRow[];
  } | null;
  bundlesEnabled: boolean;
  nextSale: {
    id: string;
    name: string;
    startsAt: string;
    endsAt: string;
    items: number;
  } | null;
};

export type StoreDealCheck = {
  itemCode: string;
  listRg: number | null;
  priceRg: number | null;
  shareAfterPct: number;
  shareCapPct: number;
  checks: { id: string; ok: boolean; text: string }[];
  ok: boolean;
};

/** Discount Engine › Sales Calendar (Islamic dates follow the moon: confirm each window one season ahead). */
export const SALES_CALENDAR = [
  {
    id: "SAL-01",
    name: "Eid al-Fitr Sale",
    window: "Last 2 days of Ramadan + Eid days",
    days: 5,
    max: 50,
  },
  {
    id: "SAL-02",
    name: "Eid al-Adha Sale",
    window: "Eid al-Adha days",
    days: 4,
    max: 50,
  },
  {
    id: "SAL-03",
    name: "National Day Sale",
    window: "Around the target market's national day",
    days: 3,
    max: 40,
  },
  {
    id: "SAL-04",
    name: "White Friday Sale",
    window: "Last weekend of November",
    days: 3,
    max: 50,
  },
] as const;

export const DAILY_BAND: [number, number] = [20, 30];
export const SALE_BAND: [number, number] = [25, 50];
