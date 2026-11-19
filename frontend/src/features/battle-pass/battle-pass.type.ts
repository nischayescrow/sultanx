import type { LocalizedText } from "../game-config/game-config.type";

/** Battle Pass S1 Rules #3: 50 tiers. */
export const BP_TIERS = 50;
/** Tiers per chapter reveal (Pass-07e): 10, 20, 30, 40, 50. */
export const BP_CHAPTER_SIZE = 10;

export type BpTier = { tier: number; free: string | null; premium: string };

export type BpChapter = { name: LocalizedText; from: number; to: number };

export type BpPrices = {
  premium_rg: number;
  catch_up: {
    one_rg: number;
    five_rg: number;
    ten_rg: number;
    per_tier_rg: number;
    cap_rg: number;
  };
  /**
   * Premium Plus (Battle Pass Rules #5a, #5b, #23): Premium + `tiers` tiers at once for `rg`
   * (1,450 RG = Premium + 10 tiers). Missing on a pass stored before it existed: the game reads
   * the default 1,450 / 10.
   */
  premium_plus?: { rg: number; tiers: number };
};

/** Premium Plus default (GDD Battle Pass Rules #5a). */
export const BP_PLUS_DEFAULT = { rg: 1450, tiers: 10 } as const;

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
