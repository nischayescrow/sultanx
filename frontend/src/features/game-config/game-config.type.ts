/**
 * Payload shapes of DriftGame's remote config keys. The server validates every
 * write with DriftGame's own schemas (backend game-config/driftgame/), so these
 * types only describe the forms.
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
};

export type ConfigKeyDetail<T = unknown> = {
  key: string;
  description: string;
  /** Role names that may edit, e.g. ["ADMIN", "LIVE_OPS"]. */
  editors: string[];
  /** Changed from the game server only (players get live socket events). */
  readOnly: boolean;
  active: { key: string; version: number; payload: T; invalid?: boolean };
  defaults: T;
  versions: ConfigVersionRow[];
};

export type ConfigIssue = { path: string; message: string };

export type LocalizedText = { en: string; ar: string };

type OffState = { when_off: "hidden" | "locked"; message: LocalizedText | null };

export type QueuedMode = OffState & {
  auto_enabled: boolean;
  custom_enabled: boolean;
  queue_timeout_s: number | null;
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
    queue_timeout_s: number | null;
    ranked_enabled: boolean;
  };
  dhc_mini: LobbyModes["royal_chase"];
  dhc_long: OffState & {
    auto_enabled: boolean;
    custom_enabled: boolean;
    queue_timeout_s: number | null;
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
  bot_fill_wait_s: number;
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

export type FlagsConfig = Record<string, boolean>;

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

export type SeasonCalendarConfig = { first_month_key: string | null };

export type FixedDay = {
  rc: number;
  lxp_boost: { multiplier: number; duration_s: number } | null;
};

export type DailyRotationItem = {
  item_id: string;
  name: { en: string; ar: string | null };
  asset_ref: { asset_type: string; asset_id: number } | null;
};

export type DailyRotationWeek = {
  week: number;
  day3: DailyRotationItem;
  day5: DailyRotationItem;
  day7: DailyRotationItem;
};

export type DailyRewardConfig = {
  days: { day1: FixedDay; day2: FixedDay; day4: FixedDay; day6: FixedDay };
  rotation_anchor: string | null;
  rotation: DailyRotationWeek[];
  legacy_bumper: boolean;
};
