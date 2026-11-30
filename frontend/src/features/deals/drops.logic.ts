import type { CatalogRow } from "../item-catalog/item-catalog.type";
import type { StoreDealsConfig } from "./deals.type";

/**
 * ADM-11 Store drops: the `drops[]` / `redrops[]` parts of the game `store` key
 * (Store Design #5–9, #13; Surfacing #23–26). The rest of the payload is kept.
 */
export type StoreDrop = {
  id: string;
  name: string;
  /** First car = the debut car. */
  cars: string[];
  accessories: string[];
  at: string;
};

export type StoreRedrop = { id: string; name: string; at: string; items: string[] };

export const DROP_MIN_ITEMS = 3;
export const DROP_MAX_CARS = 4;
export const DROP_MAX_ACCESSORIES = 4;
export const DROP_MAX_ITEMS = DROP_MAX_CARS + DROP_MAX_ACCESSORIES;
export const REDROP_MIN = 3;
export const REDROP_MAX = 5;
export const DROP_WINDOW_DAYS = 7;

/** Typed copy of the page (no i18n layer in the admin). */
export const DROPS_COPY = {
  breadcrumb: "Live ops · Store Design",
  title: "Store drops",
  intro: "A named drop every Thursday, 3–8 items, 7-day window. Planned one season ahead. Never skip a week.",
  approval: "Bilkesh approves each drop.",
  approvalGap:
    "Approval enforcement waits on the backend (NEW-4): this page saves a draft of the store setting and does not block a drop until Bilkesh signs it off.",
  teaser: "Named and numbered, 3–8 items, teased with silhouettes and a date, 7-day window with countdown.",
  limited: "Limited items exit to the Archive when the window ends and are labelled up front.",
  limitedGap:
    "Tag as LIMITED and Teaser silhouettes are not fields of the store setting or the catalog admin yet: they wait on the backend. A LIMITED chip shows where the catalog already marks the item.",
  pick: "Only live or scheduled catalog items can be picked; price comes from the catalog.",
  clock: "Times on the server clock (Riyadh), GST beside it.",
};

const DAY_MS = 86_400_000;
const GST_MS = 4 * 3_600_000;
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** `YYYY-MM-DD` of an instant on the GST clock. */
export const gstDay = (iso: string) => new Date(Date.parse(iso) + GST_MS).toISOString().slice(0, 10);

/** Weekday (0 = Sunday) of a GST calendar day. */
export const dayWeekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** The instant a drop opens on GST `day` at `hourGst`. */
export const dropInstant = (day: string, hourGst: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + hourGst * 3_600_000 - GST_MS).toISOString();

export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** "Thu 20:00 GST (19:00 Riyadh)" for the cadence. */
export const cadenceLabel = (weekday: number, hourGst: number) => {
  const two = (n: number) => String(((n % 24) + 24) % 24).padStart(2, "0");
  return `${WEEKDAYS[weekday] ?? "?"} ${two(hourGst)}:00 GST (${two(hourGst - 1)}:00 Riyadh)`;
};

/** "Thu 26 Nov 2026, 19:00 Riyadh · 20:00 GST". */
export const dropWhen = (iso: string) => {
  const t = new Date(iso);
  const riyadh = t.toLocaleString("en-GB", {
    timeZone: "Asia/Riyadh",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const gst = t.toLocaleTimeString("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" });
  return `${riyadh} Riyadh · ${gst} GST`;
};

export type DropStatus = "Live" | "Scheduled" | "Ended";

export const dropStatus = (at: string, now: number): DropStatus => {
  const start = Date.parse(at);
  if (start > now) return "Scheduled";
  return now < start + DROP_WINDOW_DAYS * DAY_MS ? "Live" : "Ended";
};

export const dropItems = (d: Pick<StoreDrop, "cars" | "accessories">) => [...d.cars, ...d.accessories];

export const nextDropId = (drops: StoreDrop[]) => {
  const top = drops.reduce((n, d) => Math.max(n, Number(/^DROP-(\d+)$/.exec(d.id)?.[1] ?? 0)), 0);
  return `DROP-${String(top + 1).padStart(2, "0")}`;
};

/** Blocking problems of a drop before it is saved (the game re-checks on save). */
export function dropIssues(
  drop: StoreDrop,
  others: StoreDrop[],
  opts: { weekday: number; hourGst: number; isLaunch: boolean },
): string[] {
  const out: string[] = [];
  if (!drop.name.trim()) out.push("Name the drop");
  if (drop.name.length > 40) out.push("Name is at most 40 characters");
  const n = dropItems(drop).length;
  if (n < DROP_MIN_ITEMS || n > DROP_MAX_ITEMS) out.push(`A drop has ${DROP_MIN_ITEMS}–${DROP_MAX_ITEMS} items (has ${n})`);
  if (drop.cars.length < 1) out.push("A drop needs a debut car (first car)");
  if (Number.isNaN(Date.parse(drop.at))) out.push("Pick the go-live day");
  else if (!opts.isLaunch && dayWeekday(gstDay(drop.at)) !== opts.weekday) {
    out.push(`A drop opens on ${WEEKDAYS[opts.weekday]} ${String(opts.hourGst).padStart(2, "0")}:00 GST`);
  }
  const taken = new Set(others.flatMap((d) => d.cars));
  drop.cars.filter((c) => taken.has(c)).forEach((c) => out.push(`${c} is in another drop`));
  return out;
}

/** The `store` payload with `drop` added or replaced (by id), kept sorted by go-live. */
export const withDrop = (cfg: StoreDealsConfig, drop: StoreDrop): StoreDealsConfig => {
  const rows = ((cfg.drops as StoreDrop[] | undefined) ?? []).filter((d) => d.id !== drop.id);
  return { ...cfg, drops: [...rows, drop].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) };
};

export const withoutDrop = (cfg: StoreDealsConfig, id: string): StoreDealsConfig => ({
  ...cfg,
  drops: ((cfg.drops as StoreDrop[] | undefined) ?? []).filter((d) => d.id !== id),
});

export const withRedrop = (cfg: StoreDealsConfig, r: StoreRedrop): StoreDealsConfig => {
  const rows = ((cfg.redrops as StoreRedrop[] | undefined) ?? []).filter((x) => x.id !== r.id);
  return { ...cfg, redrops: [...rows, r].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) };
};

export const withoutRedrop = (cfg: StoreDealsConfig, id: string): StoreDealsConfig => ({
  ...cfg,
  redrops: ((cfg.redrops as StoreRedrop[] | undefined) ?? []).filter((r) => r.id !== id),
});

/** Catalog rows a drop may carry: live or scheduled, store-sold, priced, not a placeholder. */
export const pickable = (row: CatalogRow) =>
  (row.lifecycle === "live" || row.lifecycle === "scheduled") &&
  row.source === "store" &&
  !row.placeholder &&
  (row.priceRg !== null || row.priceRc !== null);

export const isCar = (code: string) => code.startsWith("CAR-");
