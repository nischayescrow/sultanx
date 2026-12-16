import api from "../../../lib/api";
import type { ConfigKeyDetail, DailyWeekRow, LobbyBackgroundsView } from "../game-config.type";
import type { AbExposures } from "../../experiments/experiments.type";
import type { DealCheckQuery, StoreDealCheck, StoreDealsOverview } from "../../deals/deals.type";
import type { StoreRetro } from "../../retro/retro.type";
import type { AdminOverview, LiveCounts } from "../../overview/overview.type";
import type { LeaderboardSettings } from "../../leaderboard-settings/leaderboard-settings.type";

/** One remote config key served to the game (DriftGame `config_entries`). */
export type GameConfigKeySummary = {
  key: string;
  description: string;
  editors: string[];
  readOnly: boolean;
  /** Some changes of this key need LEAD approval. */
  approvalRules: boolean;
  /** 0 = DriftGame's built-in default (nothing stored yet). */
  activeVersion: number;
  drafts: number;
};

export const fetchGameConfigKeys = () =>
  api.get<{ data: GameConfigKeySummary[] }>(`/admin/game-config/keys`);

export const fetchGameConfigKey = <T>(key: string) =>
  api.get<{ data: ConfigKeyDetail<T> }>(`/admin/game-config/${key}`);

export const fetchGameConfigVersion = <T>(key: string, version: number) =>
  api.get<{ data: { version: number; status: string; payload: T } }>(
    `/admin/game-config/${key}/${version}`,
  );

/**
 * `baseVersion` (BF68 B2) is the live version the screen loaded; the game
 * refuses the save (409 CONFIG_STALE_BASE, "someone saved a newer version")
 * if another version went live since. Left out, nothing is checked.
 */
export const createGameConfigDraft = (
  key: string,
  payload: unknown,
  reason: string,
  baseVersion?: number,
) =>
  api.post<{
    message: string;
    data: { version: number; approvalRequired: string | null };
  }>(`/admin/game-config/${key}/draft`, { payload, reason, baseVersion });

/** LEAD (or ADMIN) sign-off with the approver's password; the game refuses other roles. */
export const approveGameConfigVersion = (
  key: string,
  version: number,
  reason: string,
  password: string,
) =>
  api.post<{ message: string }>(`/admin/game-config/${key}/${version}/approve`, {
    reason,
    password,
  });

/** Activates a draft, or an older version (rollback). */
export const activateGameConfigVersion = (
  key: string,
  version: number,
  reason: string,
  baseVersion?: number,
) =>
  api.post<{ message: string }>(`/admin/game-config/${key}/${version}/activate`, {
    reason,
    baseVersion,
  });

export const fetchProsperityNextSeasonStart = () =>
  api.get<{ data: string | null }>(
    `/admin/game-config/prosperity/next-season-start`,
  );

/** ADM-44: the weeks from the current one (server clock) and where their items come from. */
export const fetchDailyRewardWeeks = (count = 12) =>
  api.get<{ data: DailyWeekRow[] }>(`/admin/game-config/daily-reward/weeks?count=${count}`);

/** ADM-46 live panel + checks (game achievement stats, MF5). */
export type AchievementStats = {
  players: number;
  tier_rc: number;
  achievements: {
    id: string;
    tiers: { tier: number; threshold: number; title_id: string; players: number; pct: number }[];
  }[];
  missing_titles: string[];
};

export const fetchAchievementStats = () =>
  api.get<{ data: AchievementStats }>(`/admin/game-config/achievements/stats`);

/** Schema and rule check only; nothing is written. `issues` lists what the game refuses. */
export type GameConfigValidation =
  | { valid: true; approval_required: string | null }
  | { valid: false; issues: { path: string; message: string }[] };

export const validateGameConfig = (key: string, payload: unknown) =>
  api.post<{ data: GameConfigValidation | { data: GameConfigValidation } }>(
    `/admin/game-config/${key}/validate`,
    { payload },
  );

/** Experiments (ADM-33, ADM-35): exposures per variant and UTC day (last 7), with the SRM check. */
export const fetchAbExposures = () =>
  api.get<{ data: AbExposures }>(`/admin/game-config/ab-exposures`);

/** ADM-12 Deals: live deals, catalog share and the next sale (game `store/admin/deals`). */
/** ADM-51: backgrounds in the build, what the Lobby shows now and the next schedule (game `/config/admin/lobby-backgrounds`). */
export const fetchLobbyBackgrounds = () =>
  api.get<{ data: LobbyBackgroundsView }>(`/admin/game-config/lobby-backgrounds`);

export const fetchStoreDeals = () =>
  api.get<{ data: StoreDealsOverview }>(`/admin/game-config/store-deals`);

/** ADM-12 Checks for one proposed deal row (Discount Engine rules, nothing written). */
export const fetchStoreDealCheck = (query: DealCheckQuery) => {
  const qs = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  });
  return api.get<{ data: StoreDealCheck }>(`/admin/game-config/store-deal-check?${qs.toString()}`);
};

/** ADM-13 Friday retro: pools, coverage, curated proposals, rest + Re-Drop picks (game `store/admin/retro`). */
export const fetchStoreRetro = () => api.get<{ data: StoreRetro }>(`/admin/game-config/store-retro`);

/** ADM-13: rest approved candidates now (they leave the pool; buy button gone). The reason goes to the audit log. */
export const restStoreItems = (items: string[], reason: string) =>
  api.post<{ data: { rested: number } }>(`/admin/game-config/store-rest`, { items, reason });

/** ADM-02 Overview: live KPIs + decision queue counts (every staff role). */
export const fetchAdminOverview = () =>
  api.get<{ data: AdminOverview }>(`/admin/overview`);

/** ADM-03c / ADM-08b live counts per mode + totals (game 15 s snapshot; live-ops read). */
export const fetchLiveCounts = () => api.get<{ data: LiveCounts }>(`/admin/overview/live`);

/** ADM-50 Leaderboard settings, view-only (design read). */
export const fetchLeaderboardSettings = () =>
  api.get<{ data: LeaderboardSettings }>(`/admin/leaderboard-settings`);
