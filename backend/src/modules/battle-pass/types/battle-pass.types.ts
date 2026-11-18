import type { CatchUpOption, PassPhase, PassTrack } from '../battle-pass.rules';

/** A pass item as the client draws it (name / rarity from the M15 item master). */
export type BattlePassItemView = {
  code: string;
  name: string;
  type: string | null;
  rarity: string | null;
  asset_id: number | null;
  /** Themed cars: the 3D model (SxModelView). */
  model_code: string | null;
  car_code: string | null;
  /** Themed cars: items in the kit (PRG-11 "Car + n-item kit"). */
  kit_count: number;
  /** Test pass: the name is a placeholder, the code is stand-in art only, a claim grants nothing. */
  placeholder: boolean;
};

export type BattlePassPassView = {
  id: string;
  name: string;
  theme: string;
  month: string;
  /**
   * The ranked season the pass month falls in (`season_calendar`, Rules #2).
   * `name` is the calendar's display name (ADM-41); null when unset, and the
   * client then shows the pass name (PST-10d head / kicker, Kanak 2026-11-18).
   */
  season: { id: number; name: string | null } | null;
  phase: PassPhase;
  starts_at: string;
  ends_at: string;
  grace_ends_at: string;
  /** Days left in the pass (active) or in the grace week (grace). */
  days_left: number;
  chapters: { name: string; from: number; to: number }[];
  tiers: {
    tier: number;
    /** Cumulative BPXP to reach the tier. */
    bpxp: number;
    free: BattlePassItemView | null;
    premium: BattlePassItemView;
  }[];
  me: {
    bpxp: number;
    tier: number;
    /** BPXP into the next tier (YOU pill "n/100 BPXP"). */
    into: number;
    premium: boolean;
    tiers_bought: number;
    claimed_free: number[];
    claimed_premium: number[];
    claimable_free: number[];
    claimable_premium: number[];
    premium_reached_locked: number;
  };
  prices: { premium_rg: number; catch_up: CatchUpOption[] };
  /** Grace week: BPXP frozen, purchases only (Rules #12). */
  bpxp_frozen: boolean;
};

export type BattlePassView = {
  server_now: string;
  tier_bpxp: number;
  tiers: number;
  /** RG balance (display; routes 08a/08b, 09a/09b). */
  rg: number;
  /** False for a guest: purchases route to 08c (link first). */
  account_linked: boolean;
  active: BattlePassPassView | null;
  grace: BattlePassPassView | null;
  next: {
    id: string;
    name: string;
    theme: string;
    month: string;
    starts_at: string;
  } | null;
};

export type ClaimResult = {
  pass_id: string;
  track: PassTrack;
  tier: number;
  item: BattlePassItemView;
  /** M15 grant status: granted / already_owned / pending_catalog; `test_reward` = test pass, nothing granted. */
  status: string;
  created: boolean;
};
