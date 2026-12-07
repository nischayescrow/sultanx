import type { LocalizedText } from "../game-config/game-config.type";

/** Battle Pass Rules #3 (BF30): 30 tiers × 170 BPXP = 5,100. */
export const BP_TIERS = 30;
export const BP_TIER_BPXP = 170;
/** Rules #20: 5 chapters of 6 tiers; a chapter reveal at T6 / 12 / 18 / 24 / 30. */
export const BP_CHAPTER_SIZE = 6;
export const BP_CHAPTERS = 5;
/** Rules #22: at most 3 Drift Trails and 2 standalone Rims per pass. */
export const BP_MAX_TRAILS = 3;
export const BP_MAX_RIMS = 2;

/** Item id prefixes a pass may hold (DriftGame `BP_CATEGORIES`). */
export const BP_CATEGORIES: ReadonlySet<string> = new Set([
  "CAR", "CHR", "NFR", "PHO", "PFR", "TTL", "EXH", "UGL", "PDC", "DEC", "TRL", "ENG", "HRN", "RIM", "STK", "RNC",
]);

/**
 * Battle Pass › Open Items #6: items removed from the passes. Reserves, never
 * released in a pass, ids never reused (DriftGame `BP_RESERVE_ITEMS`).
 */
export const BP_RESERVE_ITEMS: ReadonlySet<string> = new Set(
  [
    "TRL-008 TRL-009 PHO-005 TRL-010 TRL-011 CHR-006 PFR-011 DEC-017 PFR-012 TRL-013 TRL-014 PHO-012 PHO-013 TRL-017 PFR-016 TRL-018",
    "TRL-024 TRL-025 PHO-014 TRL-026 TRL-027 CHR-008 PFR-021 DEC-029 PFR-022 TRL-029 TRL-030 PHO-021 PHO-022 TRL-033 PFR-026 TRL-034",
    "PDC-009 DEC-043 DEC-014 EXH-008 UGL-023 DEC-044 PDC-020 EXH-009 DEC-012 STK-002 UGL-009 PHO-011 EXH-020 NFR-010 TRL-016 HRN-010",
    "PFR-014 DEC-019 NFR-012 PDC-021 DEC-016 PFR-010 DEC-018 PHO-009 NFR-009 PDC-007 UGL-012 PFR-013 DEC-020 NFR-011 EXH-012 STK-005",
    "PDC-017 DEC-047 DEC-026 EXH-014 UGL-025 DEC-048 PDC-022 EXH-015 DEC-024 STK-008 UGL-017 PHO-020 EXH-022 NFR-020 TRL-032 HRN-012",
    "PFR-024 DEC-031 NFR-022 PDC-023 DEC-028 PFR-020 DEC-030 PHO-018 NFR-019 PDC-015 UGL-020 PFR-023 DEC-032 NFR-021 EXH-018 STK-011",
  ].flatMap((line) => line.split(" ")),
);

export type BpTier = { tier: number; free: string | null; premium: string };

export type BpChapter = { name: LocalizedText; from: number; to: number };

export type BpPrices = {
  premium_rg: number;
  /** Rules #8 (BF30): 1 tier 60 · 5 tiers 275 · the rest 50 per tier capped at 1,500. No 10-tier pack. */
  catch_up: {
    one_rg: number;
    five_rg: number;
    per_tier_rg: number;
    cap_rg: number;
  };
  /**
   * Premium Plus (Battle Pass Rules #5a, #5b, #23): Premium + `tiers` tiers at once for `rg`
   * (1,250 RG = Premium + 5 tiers). Missing on a pass stored before it existed: the game reads
   * the default 1,250 / 5.
   */
  premium_plus?: { rg: number; tiers: number };
};

/** Premium Plus default (GDD Battle Pass Rules #5a). */
export const BP_PLUS_DEFAULT = { rg: 1250, tiers: 5 } as const;

/**
 * A pass's own item until its art is registered (S1 Test Pass Tiers, BF30): id
 * `<pass>-<tier 2 digits><F|P>` (S1-03F), its name / rarity, the category
 * (id prefix) it will have, and the catalog item whose art stands in.
 */
export type BpPlaceholder = {
  name: string;
  category: string;
  rarity: string | null;
  stand_in: string | null;
};

/** One pass of the DriftGame `battle_passes` key (battle-passes.schema.ts). */
export type BpPass = {
  id: string;
  name: LocalizedText;
  theme: string;
  /** YYYY-MM, Asia/Riyadh. */
  month: string;
  mission_board: string;
  test_rewards: boolean;
  chapters: BpChapter[];
  tiers: BpTier[];
  prices: BpPrices;
  /** Placeholder items by id (BF30); empty when every slot is a catalog item. */
  placeholders?: Record<string, BpPlaceholder>;
};

export type BattlePassesConfig = {
  tier_bpxp: number;
  grace_days: number;
  passes: BpPass[];
};

/** A catalog row from DriftGame `GET /catalog` (M15 item master), as the admin proxy returns it. */
export type CatalogItem = {
  itemCode: string;
  assetType: string | null;
  name: string;
  rarity: string | null;
  source: string;
  hidden: boolean;
  neverSold: boolean;
  placeholder: boolean;
  carCode: string | null;
  kitSlot: string | null;
};

export type PassStatus = "draft" | "scheduled" | "live" | "grace" | "ended";

/** Theme keys the Unity client ships (Battle Pass S1 #2 / #23; Smit note 10): S1, BP1, BP2. */
export const SHIPPED_THEMES = ["sandstorm_trial", "desert_crown", "night_falcon"] as const;
