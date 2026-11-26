/**
 * ADM-13 Friday retro (M26): the game's `store/admin/retro` read. Surfacing
 * Engine #8 (curated pedestals: engine proposes 3, live-ops picks 2), #18–20
 * (rest candidates), #24–25 (Re-Drop picks), #28–29 (retro, coverage alarm).
 */

export type RetroItem = {
  itemCode: string;
  name: string;
  rarity: string | null;
  category: string;
};

export type StoreRetro = {
  now: string;
  /** The next drop week the curated pick is for (ISO, the drop opening). */
  weekOf: string;
  cycle: number;
  pools: {
    cars: number;
    carCap: number;
    accessories: number;
    accessoryCap: number;
  };
  guaranteeDays: number;
  coveragePct: number;
  longestUnseen: { itemCode: string; days: number; never: boolean } | null;
  coverageAlarm: (RetroItem & { days: number; never: boolean })[];
  curated: (RetroItem & {
    wishlists: number;
    testDrives: number;
    itemViews: number;
    picked: boolean;
  })[];
  pick: { mirage: string | null; curated: string[] } | null;
  mirageDefault: string | null;
  restCandidates: (RetroItem & {
    buysPer1k: number;
    /** Surfacing #20: why the item is never rested; null = it may rest. */
    protected: ProtectedReason | null;
  })[];
  redropPicks: (RetroItem & {
    /** Free votes + rentals (Surfacing #24). */
    votes: number;
    freeVotes: number;
    rentals: number;
    restedAt: string;
    /** Vetoed this month: below the picks. */
    vetoed: boolean;
    /** Vetoed last month: tops this month's list (Surfacing #25). */
    vetoedLastMonth: boolean;
  })[];
  /** GST month a Veto is recorded under (`store.redrop_vetoes`). */
  vetoMonth: string;
  resting: number;
};

export type ProtectedReason = "new" | "earned_edition" | "live_deal";

/** Board chip text per protection (Surfacing #20). */
export const PROTECTED_LABEL: Record<ProtectedReason, string> = {
  new: "Protected · under 42 days",
  earned_edition: "Protected · Earned Edition",
  live_deal: "Protected · in a live deal",
};

/** A `store.redrop_vetoes` row (Surfacing #25). */
export type RedropVeto = { month: string; item: string };

/** The `store.pedestals` row the retro writes for the next week. */
export type PedestalWeek = {
  week_of: string;
  mirage: string | null;
  curated: string[];
};

export const CURATED_PICKS = 2;

/** The retro's weekly slot (Surfacing #28). */
/** Surfacing #28 "Fri 4 PM GST", on the Riyadh clock. */
export const RETRO_SLOT = "Fri 15:00 Riyadh";
