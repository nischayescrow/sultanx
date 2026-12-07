/**
 * M26c · ADM-15 Item catalog / 15b Item editor / 15c Price change sign-off
 * (DriftGame `catalog/admin/*`; Lobby Config #11 + #31, Store Catalog #11).
 */
export type Lifecycle = "draft" | "scheduled" | "live" | "archived";
export type EditScope = "none" | "text" | "all";
export type Rarity = "common" | "rare" | "epic" | "legendary" | "royal";

export const CATALOG_TABS = [
  "All",
  "Cars",
  "Identity",
  "Car accessories",
  "Stickers",
  "Utility",
] as const;
export type CatalogTab = (typeof CATALOG_TABS)[number];

export const RARITIES: Rarity[] = ["common", "rare", "epic", "legendary", "royal"];

/** Rarity colours of the board (`RC` map in ADM-LiveOps-Master). */
export const RARITY_COLOR: Record<string, string> = {
  common: "#64748b",
  uncommon: "#16a34a",
  rare: "#2563eb",
  epic: "#9333ea",
  legendary: "#ea580c",
  royal: "#b8860b",
};

/** Categories › ID Prefixes that Live Ops can add (DriftGame refuses the rest). */
export const NEW_ITEM_PREFIXES: { prefix: string; label: string }[] = [
  { prefix: "CAR", label: "Car · Car (themed instance)" },
  { prefix: "CHR", label: "Player Identity · Character" },
  { prefix: "NFR", label: "Player Identity · Name Frame" },
  { prefix: "PFR", label: "Player Identity · Photo Frame" },
  { prefix: "TTL", label: "Player Identity · Player Title" },
  { prefix: "RIM", label: "Car Accessories · Rims" },
  { prefix: "UGL", label: "Car Accessories · Neon Underglow" },
  { prefix: "EXH", label: "Car Accessories · Exhaust FX" },
  { prefix: "TRL", label: "Car Accessories · Drift Trail" },
  { prefix: "DEC", label: "Car Accessories · Decals" },
  { prefix: "PDC", label: "Car Accessories · Number Plate Decoration" },
  { prefix: "ENG", label: "Car Accessories · Engine Sound Pack" },
  { prefix: "HRN", label: "Car Accessories · Horn Sound" },
  { prefix: "STK", label: "Stickers · Sticker Animated" },
];

export type PricePoint = {
  priceRc: number | null;
  priceRg: number | null;
  rarity: string | null;
};

export type PriceChange = {
  id: string;
  code: string;
  name: string;
  from: PricePoint;
  to: PricePoint;
  band: string;
  inside: boolean;
  reason: string;
  status: "waiting" | "approved" | "applied" | "rejected" | "superseded";
  requestedBy: string | null;
  requestedRole: number | null;
  requestedAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  effectiveAt: string | null;
  waitDealId: string | null;
  appliedAt: string | null;
};

export type CatalogRow = {
  code: string;
  name: string;
  tab: Exclude<CatalogTab, "All">;
  category: string | null;
  type: string | null;
  rarity: string | null;
  priceRc: number | null;
  priceRg: number | null;
  packs: { qty: number; priceRg: number }[] | null;
  lifecycle: Lifecycle;
  note: string | null;
  scope: EditScope;
  source: string;
  limited: boolean;
  earnedEdition: boolean;
  placeholder: boolean;
  created: boolean;
  pending: PriceChange | null;
};

export type CatalogList = {
  data: CatalogRow[];
  total: number;
  tabs: { tab: CatalogTab; count: number }[];
  waitingSignOff: number;
};

export type Band = {
  kind: "band" | "car" | "earned";
  rc: [number, number] | null;
  rg: [number, number] | null;
};

/** BF33 · ADM-15b: when an Archived item may go Live again (Store Design #13). */
export type Relist = {
  allowed: boolean;
  redrop: { id: string; name: string; at: string; open: boolean } | null;
};

export type ItemDetail = CatalogRow & {
  description: string | null;
  art: string | null;
  assetId: number | null;
  modelCode: string | null;
  carCode: string | null;
  kit: { code: string; name: string }[];
  release: {
    mode: "date" | "drop";
    at: string | null;
    releasedAt: string | null;
    gdd: string | null;
  };
  storedLifecycle: Lifecycle | null;
  /**
   * BF33 · Store Design #13: for an Archived item, whether it may go Live now (only while a
   * Re-Drop in `store.redrops` that lists it is open) and that Re-Drop (open, else the next
   * planned one). Null when the item is not Archived; absent on older servers.
   */
  relist?: Relist | null;
  seed: PricePoint & { name: string } | null;
  band: Band;
  checks: { idOk: boolean; issues: string[]; warnings: string[]; artAttached: boolean };
  rev: number;
  changes: PriceChange[];
};

export type ItemCheck = {
  code: string;
  assetId: number | null;
  idOk: boolean;
  issues: string[];
  warnings: string[];
  artAttached: boolean;
  signOff: boolean;
  band: Band;
  kit: { code: string; name: string }[];
};

export type NewItemBody = {
  prefix: string;
  name: string;
  description: string | null;
  rarity: Rarity;
  priceRc: number | null;
  priceRg: number | null;
  modelCode: string | null;
  art: string | null;
  lifecycle: "draft" | "scheduled" | "live";
  releaseAt: string | null;
  reason?: string;
};

export type EditItemBody = {
  rev: number;
  name?: string;
  description?: string | null;
  art?: string | null;
  rarity?: Rarity;
  priceRc?: number | null;
  priceRg?: number | null;
  lifecycle?: Lifecycle;
  releaseAt?: string | null;
  reason?: string;
};

export type CatalogDefaults = {
  version: number;
  default_photo: string | null;
  default_frame: string | null;
};

/** Art the client ships for the Defaults (GDD 2026-11-26 final art). */
export const DEFAULT_ART_INFO: Record<string, { name: string; size: string; what: string }> = {
  profile_100: { name: "Profile_100", size: "512 × 512", what: "grey Captain silhouette" },
  frame_01: { name: "Frame_01", size: "236 × 236", what: "transparent" },
  grey_photo: { name: "grey_photo (BF11 temporary)", size: "512 × 512", what: "temporary art" },
  plain_frame: { name: "plain_frame (BF11 temporary)", size: "236 × 236", what: "temporary art" },
};

export const fmtPrice = (p: { priceRc: number | null; priceRg: number | null }) =>
  [
    p.priceRc != null ? `${p.priceRc.toLocaleString("en-US")} RC` : null,
    p.priceRg != null ? `${p.priceRg.toLocaleString("en-US")} RG` : null,
  ]
    .filter(Boolean)
    .join(" · ") || "—";

/**
 * Lifecycle moves DriftGame allows (`catalog-admin.rules.ts` MOVES): once Live an
 * item never goes back to Draft / Scheduled (Captains may own it). Archived → Live only
 * through a Re-Drop (Store Design #13, BF33): the game says when in `ItemDetail.relist`
 * and refuses any other relist with CATALOG_REDROP_ONLY.
 */
export const LIFECYCLE_MOVES: Record<Lifecycle, Lifecycle[]> = {
  draft: ["draft", "scheduled", "live", "archived"],
  scheduled: ["draft", "scheduled", "live", "archived"],
  live: ["live", "archived"],
  archived: ["archived", "live"],
};

/** Longest reason / note DriftGame's catalog API keeps (zod `max(500)`). */
export const CATALOG_REASON_MAX = 500;
/** Longest search text DriftGame's catalog list takes (`q` max 80). */
export const CATALOG_SEARCH_MAX = 80;

/** DriftGame's error code (`CATALOG_STALE`, `CATALOG_ID_TAKEN`, …) passed through by the admin API. */
export const apiCode = (error: unknown): string | undefined =>
  (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code as string | undefined;

/** An ISO instant cut to the minute (the editor's release input has no seconds). */
export const toMinute = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(Math.floor(t / 60_000) * 60_000).toISOString();
};

export const lifecycleLabel = (l: Lifecycle) =>
  l === "draft" ? "Draft" : l === "scheduled" ? "Scheduled" : l === "live" ? "Live" : "Archived";

export const cap = (s: string | null | undefined) =>
  s ? s.charAt(0).toUpperCase() + s.slice(1) : "—";
