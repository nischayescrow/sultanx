import { fromRiyadhInput } from "../game-config/datetime";
import {
  DAILY_BAND,
  SALE_BAND,
  SALES_CALENDAR,
  type DailyDealOverride,
  type SeasonalSale,
  type StoreDealsConfig,
} from "./deals.type";

const DAY_MS = 86_400_000;
export const ITEM_ID = /^(CAR-\d{3}|[A-Z]{3}-(\d{3}|S\d{2}|M\d{2}))$/;

/** Sale price: list × (1 − pct), rounded down to the nearest 10 RG (Discount Engine #11). */
export const salePrice = (list: number, pct: number) =>
  Math.floor((list * (100 - pct)) / 100 / 10) * 10;

export const rg = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : `${n.toLocaleString("en-US")} RG`;

/** Riyadh clock label for an ISO instant. */
export const riyadhLabel = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    timeZone: "Asia/Riyadh",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00+03:00`).toLocaleDateString("en-GB", {
    timeZone: "Asia/Riyadh",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** The `store` payload with one Daily Deal override for `o.day` (replacing that day's). */
export const withOverride = (
  cfg: StoreDealsConfig,
  o: DailyDealOverride,
): StoreDealsConfig => ({
  ...cfg,
  daily_deal: {
    ...cfg.daily_deal,
    overrides: [
      ...cfg.daily_deal.overrides.filter((x) => x.day !== o.day),
      o,
    ].sort((a, b) => a.day.localeCompare(b.day)),
  },
});

export const withoutOverride = (
  cfg: StoreDealsConfig,
  day: string,
): StoreDealsConfig => ({
  ...cfg,
  daily_deal: {
    ...cfg.daily_deal,
    overrides: cfg.daily_deal.overrides.filter((x) => x.day !== day),
  },
});

/** The `store` payload with sale `s` added or replaced (by id), in start order. */
export const withSale = (
  cfg: StoreDealsConfig,
  s: SeasonalSale,
): StoreDealsConfig => ({
  ...cfg,
  sales: [...cfg.sales.filter((x) => x.id !== s.id), s].sort((a, b) =>
    a.starts_at.localeCompare(b.starts_at),
  ),
});

export const withoutSale = (
  cfg: StoreDealsConfig,
  id: string,
): StoreDealsConfig => ({
  ...cfg,
  sales: cfg.sales.filter((x) => x.id !== id),
});

/** Form problems the game would refuse anyway (schema), shown before sending. */
export function dailyIssues(
  item: string,
  pct: number,
  day: string,
  today: string,
): string[] {
  const out: string[] = [];
  if (!ITEM_ID.test(item)) out.push("Pick an item id (PREFIX-###).");
  if (!(pct >= DAILY_BAND[0] && pct <= DAILY_BAND[1]))
    out.push("Daily Deal depth is 20–30%.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) out.push("Pick the day.");
  else if (day < today) out.push("The day has passed.");
  return out;
}

export function saleIssues(sale: {
  id: string;
  startsLocal: string;
  endsLocal: string;
  items: { item: string; pct: number }[];
}): string[] {
  const out: string[] = [];
  const cal = SALES_CALENDAR.find((c) => c.id === sale.id);
  if (!sale.startsLocal || !sale.endsLocal)
    out.push("Set the start and the end.");
  else {
    const days =
      (Date.parse(fromRiyadhInput(sale.endsLocal)) -
        Date.parse(fromRiyadhInput(sale.startsLocal))) /
      DAY_MS;
    if (!(days >= 3 && days <= 5))
      out.push("A Seasonal Sale runs 3–5 days (Discount Engine #25).");
  }
  if (sale.items.length === 0) out.push("Add at least one item.");
  const seen = new Set<string>();
  for (const r of sale.items) {
    if (!ITEM_ID.test(r.item))
      out.push(`${r.item || "A row"}: pick an item id.`);
    if (seen.has(r.item)) out.push(`${r.item} is listed twice.`);
    seen.add(r.item);
    const max = cal?.max ?? SALE_BAND[1];
    if (!(r.pct >= SALE_BAND[0] && r.pct <= max))
      out.push(
        `${r.item || "A row"}: depth is ${SALE_BAND[0]}–${max}% for ${sale.id}.`,
      );
  }
  return out;
}
