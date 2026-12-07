import type {
  CatchUpOption,
  PassPhase,
  PassTrack,
  PremiumPlusOffer,
} from '../battle-pass.rules';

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
  /**
   * BF30 placeholder item (S1 `S1-<tier>F/P`): real name and rarity, art not
   * registered yet. `type` / `asset_id` / model fields are the stand-in's
   * (the BP1 item it recolours); a claim still grants (held for the catalog,
   * `pending_catalog`), so missing art never blocks it.
   */
  art_pending: boolean;
  /** The stand-in item id whose art shows meanwhile (`art_pending`), else null. */
  stand_in: string | null;
};

/** One tier's rewards as the client draws them (pass screen, FTU-07 preview). */
export type BattlePassTierView = {
  tier: number;
  /** Cumulative BPXP to reach the tier. */
  bpxp: number;
  free: BattlePassItemView | null;
  premium: BattlePassItemView;
  /** Rules #20: the chapter's last tier (T6 / 12 / 18 / 24 / 30), the chapter reveal. */
  chapter_end: boolean;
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
  /** Rules #20: 5 chapters of 6 tiers; `done` = the Captain reached its end tier (revealed). */
  chapters: { name: string; from: number; to: number; done: boolean }[];
  tiers: BattlePassTierView[];
  me: {
    bpxp: number;
    tier: number;
    /** BPXP into the next tier (YOU pill "n/170 BPXP"). */
    into: number;
    premium: boolean;
    tiers_bought: number;
    claimed_free: number[];
    claimed_premium: number[];
    claimable_free: number[];
    claimable_premium: number[];
    premium_reached_locked: number;
    /** Chapters complete at this tier (0–5): end tiers 6 / 12 / 18 / 24 / 30 reached. */
    chapters_done: number;
  };
  prices: {
    premium_rg: number;
    catch_up: CatchUpOption[];
    /** Rules #8 / Ashish §60: true once the Captain's catch-up spend for this pass reached the cap; catch-up is no longer sold (PRG-09 draws the options disabled, at list prices). */
    catch_up_closed: boolean;
    /** PRG-08 Premium Plus card (Rules #5a/#5b); null while Premium is owned, past tier 25 or the pass is closed. */
    premium_plus: PremiumPlusOffer | null;
  };
  /** Grace week: BPXP frozen, purchases only (Rules #12). */
  bpxp_frozen: boolean;
};

/**
 * LOB-01 Battle Pass button state (Battle Pass Rule 25); the client only shows it.
 * `active`: a pass is live (tier line, opens PRG-07). `grace`: no pass live, the
 * ended pass is in its grace week (tier line, opens PRG-07 for grace buys, Rule 12).
 * `next`: no pass live, the next pass is scheduled ("NEXT PASS · starts in Xd",
 * tap opens its preview, no purchase). `none`: "Coming soon", not tappable.
 */
export type BattlePassLobbyState = 'active' | 'grace' | 'next' | 'none';

export type BattlePassView = {
  server_now: string;
  lobby: BattlePassLobbyState;
  /**
   * Battle Pass #26: rewards reached and not claimed yet, on the live pass and
   * the pass in its grace week (both tracks). > 0 = the Lobby Battle Pass
   * tile's red dot.
   */
  unclaimed: number;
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
    /**
     * The next pass's rewards, for its preview: FTU-07 when no pass is live
     * (Onboarding Rule 11) and the Lobby "NEXT PASS" tap (Battle Pass Rule 25).
     */
    tiers: BattlePassTierView[];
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
