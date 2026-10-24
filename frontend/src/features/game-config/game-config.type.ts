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
  createdAt: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  retiredAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalReason: string | null;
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

type OffState = { when_off: "hidden" | "locked"; message: LocalizedText | null };

/** Seconds an auto queue waits before bots fill (per mode); the queue never times out. */
export type QueuedMode = OffState & {
  auto_enabled: boolean;
  custom_enabled: boolean;
  bot_fill_wait_s: number;
  mmr_band: number | null;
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
};

export type ProsperityConfig = {
  changes: ProsperityChange[];
  source_fine_tune: Record<ProsperitySource, number>;
  applies_to: ProsperitySource[];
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

export type SoftResetTarget = {
  rank: RankName;
  sub_tier: number | null;
  xp: number;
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

/** `economy` key (ADM-42). */
export type EconomyConfig = {
  level_up_rc: number;
  base_pay_rc: number;
  rc_daily_alert: number;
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
  emergency: (Omit<MaintenanceWindow, "start_at"> & { started_at: string }) | null;
};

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
  audience: "all";
  platforms: ("android" | "ios")[];
  min_build: number | null;
  per_session: number;
  cooldown_h: number;
  per_day: number | null;
  per_window: number | null;
};

/** `popups` key: Lobby surfacing popups (Lobby Config R18, Live Events R10, ADM-07). */
export type PopupsConfig = {
  max_per_session: number;
  items: PopupItem[];
};
