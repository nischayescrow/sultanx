import api from "../../../lib/api";
import type { ConfigKeyDetail, DailyWeekRow } from "../game-config.type";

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

export const createGameConfigDraft = (
  key: string,
  payload: unknown,
  reason: string,
) =>
  api.post<{
    message: string;
    data: { version: number; approvalRequired: string | null };
  }>(`/admin/game-config/${key}/draft`, { payload, reason });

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
) =>
  api.post<{ message: string }>(`/admin/game-config/${key}/${version}/activate`, {
    reason,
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
