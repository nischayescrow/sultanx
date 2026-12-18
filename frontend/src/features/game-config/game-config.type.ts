/**
 * Payload shapes of DriftGame's remote config keys. DriftGame validates every
 * write (config admin API, T35), so these types only describe the forms.
 */

export type ConfigEntryStatus = "draft" | "active" | "retired" | "default";

export type ConfigVersionRow = {
  version: number;
  status: ConfigEntryStatus;
  reason: string | null;
  createdBy: string | null;
  /** Drafter's staff id (BF61: the same login can't approve its own draft). */
  createdById?: string | null;
  createdAt: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  retiredAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalReason: string | null;
  /** BF68 B2: the live version this draft was made from; null / absent when not stored. */
  baseVersion?: number | null;
  /** Why making it live needs LEAD approval; null when it does not. */
  approvalRequired: string | null;
};

export type ConfigKeyDetail<T = unknown> = {
  key: string;
  description: string;
  /** Role names that may edit, e.g. ["ADMIN", "LIVE_OPS"]. */
  editors: string[];
  readOnly: boolean;
  approvalRules: boolean;
  active: { key: string; version: number; payload: T; invalid?: boolean };
  versions: ConfigVersionRow[];
};

export type ConfigIssue = { path: string; message: string };

/** Phase 1 is English only: `ar` is optional (null) until Phase 2. */
export type LocalizedText = { en: string; ar: string | null };

/** LC-R3: hidden, or locked with the admin message and an optional 'Will open by' instant (ISO, display only). */
type OffState = { when_off: "hidden" | "locked"; message: LocalizedText | null; opens_at?: string | null };

/** Seconds an auto queue waits before bots fill (per mode); the queue never times out. */
export type QueuedMode = OffState & {
  auto_enabled: boolean;
  custom_enabled: boolean;
  bot_fill_wait_s: number;
  mmr_band: number | null;
  /** BF26 EX-005 (Maulik §89 #2): +MMR per `mmr_band_widen_every_s`, capped at `mmr_band_cap` (null = none). */
  mmr_band_widen?: number | null;
  mmr_band_widen_every_s?: number;
  mmr_band_cap?: number | null;
  new_player_pool_matches: number;
};

export type LobbyModes = {
  training: OffState & { enabled: boolean };
  drift_club: OffState & { auto_enabled: boolean; custom_enabled: boolean };
  drift_duel: QueuedMode;
  elimination: QueuedMode;
  royal_chase: OffState & {
    auto_enabled: boolean;
    custom_enabled: boolean;
    bot_fill_wait_s: number;
    ranked_enabled: boolean;
  };
  dhc_mini: LobbyModes["royal_chase"];
  dhc_long: OffState & {
    auto_enabled: boolean;
    custom_enabled: boolean;
    bot_fill_wait_s: number;
  };
};

export type LobbyConfig = {
  modes: LobbyModes;
  club: {
    room_size: number;
    challenge_s: number;
    roam_s: number;
    max_shards: number | null;
    /** Drift Club #59: room length in minutes (default 60; absent on versions before MF9). */
    room_min?: number;
  };
};

export type CarGrabConfig = {
  car_stack: string[];
  grab_slot_frequency: number;
  announce_lead_s: number;
  min_room_players: number;
  winner_delay_enabled: boolean;
  consolation_reward_enabled: boolean;
  active_window: { from: string; to: string } | null;
  /** ADM-05 convergence (Ashish 2026-12-01 row 15): gate 50 %, red flag under 35 %. */
  convergence_gate_pct?: number;
  convergence_red_flag_pct?: number;
};

export const PROSPERITY_SOURCES = [
  "match",
  "mission",
  "daily_bonus",
  "club_challenge",
  "milestone",
] as const;
export type ProsperitySource = (typeof PROSPERITY_SOURCES)[number];

export type ProsperityChange = {
  index: number;
  effective_from: string;
  emergency: boolean;
  statement: LocalizedText;
  disclosure: LocalizedText | null;
  /** Emergency only: `exploit` is the one category (Ashish 2026-12-01 row 11). */
  category?: "exploit" | null;
  /** BF34b #4 (ADM-06b): the seasonal Market Review this change comes from. */
  market_review_ref?: string | null;
};

/** BF34b NEW-1: `applies_to` is gone; the index applies to all five sources. */
export type ProsperityConfig = {
  changes: ProsperityChange[];
  source_fine_tune: Record<ProsperitySource, number>;
  rounding: "floor";
};

export const RANK_NAMES = [
  "salik",
  "saqr",
  "fursan",
  "ameer",
  "malik",
  "sultan_x",
] as const;
export type RankName = (typeof RANK_NAMES)[number];

/**
 * BF34b NEW-10: only `carry_pct` is stored; the start RXP is calculated by the
 * game as MROUND(GDD sub-tier size × carry %, 5) (RA Formulas #22).
 */
export type SoftResetTarget = {
  rank: RankName;
  sub_tier: number | null;
  carry_pct: number;
};

export type RankKeyConfig = {
  streak_scope: "season" | "session";
  soft_reset: Record<RankName, SoftResetTarget>;
};

/** One season (Asia/Riyadh): ids 1..n, back to back, passes ≤ months. */
export type SeasonDef = {
  id: number;
  /** First month, YYYY-MM. */
  start: string;
  months: number;
  passes: number;
  /** e.g. "Ramadan season"; `ar` optional. Unset = no name. */
  name?: LocalizedText | null;
};

export type SeasonCalendarConfig = { seasons: SeasonDef[] };

/** Mission RC by difficulty for one cadence (Mission Machine › RC Rewards). */
export type DifficultyRc = { easy: number; medium: number; hard: number };

/** `economy` key (ADM-42). */
export type EconomyConfig = {
  level_up_rc: number;
  base_pay_rc: number;
  rc_daily_alert: number;
  /** RC with every achievement tier (Achievements R2; MF5). */
  ach_tier_rc: number;
  /** RC per full-rank promotion, every season (Rank Rewards R3; MF5). */
  rank_promotion_rc: number;
  /** A Regular Captain's RC a day (Wishlist "days away" estimate; default 320). */
  regular_rc_per_day: number;
  /** Daily 15/20/35, weekly 35/55/80 (MF5). */
  mission_rc_table: { daily: DifficultyRc; weekly: DifficultyRc };
};

/** One rarity's rental prices in RG: 1 / 3 / 7 real-time days (Car Trial #6). */
export type RentPrices = { d1: number; d3: number; d7: number };

/** `store.rentals` (G07 · Car Trial & Rental; ADM-42 Rentals and Test Drive). */
export type RentalsConfig = {
  /** Free Test Drive budget per car, per account, in minutes of driving. */
  test_drive_minutes: number;
  /** RG per term; Epic and above only (Rare cars are never rented). */
  prices: { epic: RentPrices; legendary: RentPrices; royal: RentPrices };
  /** NT-015 lead time: 7-day rentals `long`, 1- and 3-day rentals `short`. */
  expiring_hours: { long: number; short: number };
};

/** The `store` key as ADM-42 edits it: only `rentals`; the rest passes through. */
export type StoreRentalsKey = { rentals: RentalsConfig } & Record<string, unknown>;

/** One lifetime achievement (ADM-46, `ach_defs` key). */
export type AchDef = {
  id: string;
  task_key: string;
  mode: "drift_duel" | "elimination" | "drift_club";
  /** Bronze, Silver, Gold, Platinum, Royal; rising. */
  thresholds: number[];
  /** Player Title per tier, Bronze → Royal (GDD-owned). */
  titles: string[];
};

/** `ach_defs` key (ADM-46, MF5). The counting scope is fixed by the GDD. */
export type AchDefsConfig = {
  counting_scope: {
    rooms: "auto_rooms";
    drift_club_public_rooms: true;
    custom_rooms: false;
    modes: string[];
  };
  achievements: AchDef[];
};

export const TRAIL_TINTS = ["saqr", "fursan", "ameer", "malik", "sultan_x"] as const;
export type TrailTint = (typeof TRAIL_TINTS)[number];

/** `season_trails` key (ADM-41 trail IDs, MF5): one TRL-### per tint per season. */
export type SeasonTrailsConfig = {
  seasons: { season_id: number; trails: Record<TrailTint, string> }[];
};

/** `maintenance` key (ADM-08). */
export type MaintenanceWindow = {
  id: string;
  start_at: string;
  eta: string | null;
  message: LocalizedText;
};

export type MaintenanceConfig = {
  banner_lead_s: number | null;
  scheduled: MaintenanceWindow | null;
  emergency:
    | (Omit<MaintenanceWindow, "start_at"> & {
        started_at: string;
        /** ADM-08b chip (BF34b #6); staff-only, never sent to players. */
        category?: MaintenanceCategory | null;
        /** ADM-08b "Started by": staff id; the admin BFF adds the name. */
        started_by?: string | null;
        started_by_name?: string | null;
      })
    | null;
};

/** ADM-08b emergency category (game `MAINTENANCE_CATEGORIES`). */
export type MaintenanceCategory = "security" | "exploit" | "backend_incident";

/** `version_policy` key (ADM-09): integer builds shared by Android and iOS. */
export type VersionPolicyConfig = {
  msv: number | null;
  recommended: number | null;
  latest: number | null;
  store_urls: { android: string | null; ios: string | null };
  releases: { build: number; released_at: string }[];
};

export type FixedDay = {
  rc: number;
  lxp_boost: { multiplier: number; duration_s: number } | null;
};

export type DailyRotationItem = {
  item_id: string;
  name: { en: string; ar: string | null };
  asset_ref: { asset_type: string; asset_id: number } | null;
};

/** Day 5: a free rental of the week's Thursday drop car (DR R15); `car_id` null = not set yet. */
export type DailyRental = { car_id: string | null; minutes: number };

/** One reward per day (DR R13): Day 3 cosmetic, Day 5 drop-car rental, Day 7 exclusive (DR R5). */
export type DailyWeekItems = {
  day3: DailyRotationItem;
  day5: DailyRental;
  day7: DailyRotationItem;
};

/** `daily_reward` key (DESIGN): the fixed days only since MF4. */
export type DailyRewardConfig = {
  days: { day1: FixedDay; day2: FixedDay; day4: FixedDay; day6: FixedDay };
  legacy_bumper: boolean;
};

/**
 * `daily_reward_weeks` key (LIVE_OPS, MF4): every Mon–Sun week stands alone.
 * Launch weeks are used once from `launch_start`; after that each ISO week
 * has its own entry, set before it starts; no entry = fixed days only.
 */
export type DailyRewardWeeksConfig = {
  launch_start: string | null;
  launch_weeks: (DailyWeekItems & { week: number })[];
  weeks: (DailyWeekItems & { iso_week: string })[];
};

/** One row of the game's ADM-44 week list (`GET /reward/admin/weeks`). */
export type DailyWeekRow = {
  iso_week: string;
  week_start: string;
  current: boolean;
  source: "launch" | "live_ops" | "none";
  launch_week: number | null;
  day3: { item_id: string; name: string } | null;
  day5: { car_id: string | null; minutes: number } | null;
  day7: { item_id: string; name: string } | null;
  warning: string | null;
};

/** What a Lobby popup's button opens (ADM-07 "Target"). */
export type PopupTargetKind = "event" | "offer" | "drop" | "battle_pass" | "screen";

/** One Lobby surfacing popup (game `popups` key, M05). Priority 1 = highest. */
export type PopupItem = {
  id: string;
  enabled: boolean;
  target: { kind: PopupTargetKind; ref: string | null };
  title: LocalizedText;
  body: LocalizedText;
  cta: LocalizedText;
  art: string | null;
  window: { from: string; to: string };
  priority: number;
  /** "all" (All Captains) or one ADM-27 segment id `SG-##` (BF34b #5). */
  audience: "all" | string;
  platforms: ("android" | "ios")[];
  min_build: number | null;
  /**
   * Kept by the game (default 1) so stored configs read; not in the GDD and
   * hidden here: the global limit of 1 per session decides (Maulik §102 #3).
   */
  per_session: number;
  /** Not used since Ashish row 14 (Maulik §104): the global `cooldown_h` decides. Kept; hidden here. */
  cooldown_h: number;
  per_day: number | null;
  per_window: number | null;
};

/** `popups` key: Lobby surfacing popups (Lobby Config R18, Live Events R10, ADM-07). */
export type PopupsConfig = {
  /** Lobby Config #21: at most 1 surfacing popup per app session (0 = off). */
  max_per_session: number;
  /**
   * Ashish row 14 (Maulik §104): one global cooldown per Captain across all offer / drop popups,
   * in hours (default 24). Battle Pass popups are exempt.
   */
  cooldown_h?: number;
  items: PopupItem[];
};

/** A scheduled Lobby background: [start_at, end_at) on the server clock (Lobby Config #34). */
export type LobbyBackgroundSchedule = { id: string; key: string; start_at: string; end_at: string };

/** `lobby_background` key (ADM-51, Lobby Config #33–35; BF42). */
export type LobbyBackgroundConfig = {
  /** Shown when no schedule is live. */
  manual_key: string;
  /** Schedules cannot overlap; a live one overrides the manual background. */
  schedules: LobbyBackgroundSchedule[];
};

/** A background that ships in the game build (key + name; no upload). */
export type LobbyBackgroundDef = { key: string; name: string };

/** Game `GET /config/admin/lobby-backgrounds`: the build list and what shows now. */
export type LobbyBackgroundsView = {
  backgrounds: LobbyBackgroundDef[];
  default_key: string;
  version: number;
  live: { key: string; source: "schedule" | "manual"; schedule_id: string | null; ends_at: string | null };
  next: LobbyBackgroundSchedule | null;
  /** Server time used for `live` / `next` (ISO). */
  now: string;
};

/** One mission of a pass board (ADM-48, `mission_boards` key). */
export type MissionDef = {
  id: string;
  type: "daily" | "weekly";
  /** Weekly: week of the season; daily: day of the season. */
  index: number;
  task_type: "SR1" | "SR2" | "SR3" | "SR4" | "SR5" | "SR6";
  mode: "drift_duel" | "elimination" | "drift_club" | "training";
  match_type: "single_match" | "cumulative";
  target: number;
  text: LocalizedText;
  difficulty: "easy" | "medium" | "hard";
  /** Editable here; RC comes from Economy values by difficulty. */
  bpxp: number;
};

/** `mission_boards` key (ADM-48, MF5): each pass's daily + weekly boards. */
export type MissionBoardsConfig = {
  passes: { pass_id: string; name: string; month: string; missions: MissionDef[] }[];
};

/**
 * Level reward category (GDD Level Rewards › Levels; `level_rewards` key, M08).
 * Post-Match Stamps, Character Emotes and Companions were cut by the GDD of
 * 2026-11-16 (MF13).
 */
export type LevelRewardCategory =
  | "drift_trail"
  | "decals"
  | "name_frame"
  | "car"
  | "player_title"
  | "number_plate_decoration"
  | "photo_frame"
  | "exhaust_fx"
  | "rename_card"
  | "photo"
  | "engine_sound_pack"
  | "horn_sound"
  | "sticker_animated";

/** One Player Level (ADM-49). Only `item_id` / `placeholder` are config. */
export type LevelRewardRow = {
  level: number;
  set: number;
  category: LevelRewardCategory;
  rarity: "common" | "uncommon" | "rare" | "epic" | "legendary" | "royal" | "utility";
  milestone: string | null;
  star: boolean;
  anchor: boolean;
  item_id: string;
  /** `<PREFIX>-TBD-L<NN>` until the GDD names the item (Open Items #1/#2). */
  placeholder: boolean;
};

/** `level_rewards` key (ADM-49, M08): one reward per level L1–L50. */
export type LevelRewardsConfig = { levels: LevelRewardRow[] };

/**
 * `ua_source` values (Analytics › User Properties, GDD 2026-11-26):
 * `creator_<code>` (one per creator) / meta / tiktok / snap / google / organic.
 */
export const UA_CHANNELS = ["meta", "tiktok", "snap", "google", "organic"] as const;
export type UaChannel = (typeof UA_CHANNELS)[number];
export type UaSource = UaChannel | `creator_${string}`;

/** A creator code (Maulik §71.3): lower-case letters, digits and _, at most 28 chars (`creator_<code>` fits GA4's 36). Same rule as DriftGame. */
export const CREATOR_CODE = /^[a-z0-9_]{1,28}$/;
export const CREATOR_PREFIX = "creator_";

/** Install attribution (`analytics_attribution`, ADMIN only; M25). */
export type AnalyticsAttributionConfig = {
  /** Raw referrer `utm_source` (lower-case) → ua_source; at most 500. */
  exact: Record<string, UaSource>;
  /** Checked in order after `exact`; at most 50. */
  prefixes: { prefix: string; source: UaSource }[];
};

/**
 * `help_centre` key (SET-16; Customer Support Open Items 1, BF85): the one
 * link an article may carry. `store_support` = "Contact the store" (Apple or
 * Google support by platform); `manage_subscriptions` = "Manage subscriptions"
 * (the store's subscription page).
 */
export const HELP_LINK_KINDS = ["none", "store_support", "manage_subscriptions"] as const;
export type HelpLinkKind = (typeof HELP_LINK_KINDS)[number];

export type HelpArticle = {
  id: string;
  title: { en: string; ar: string | null };
  body: { en: string; ar: string | null } | null;
  steps: { en: string; ar: string | null }[];
  /** Mirror of `link_kind === "store_support"` (kept for game builds from before BF85). */
  store_links?: boolean;
  link_kind?: HelpLinkKind;
};

export type HelpStoreUrls = { google_play: string | null; app_store: string | null };

export type HelpCentreConfig = {
  topics: { category: string; articles: HelpArticle[] }[];
  /** "Contact the store": null = the button is hidden on that platform. */
  store_support_urls: HelpStoreUrls;
  /** "Manage subscriptions": null = the link is hidden on that platform. */
  store_subscription_urls: HelpStoreUrls;
};
