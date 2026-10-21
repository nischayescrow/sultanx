import api from "../../../lib/api";
import type { ConfigKeyDetail } from "../game-config.type";

/** One remote config key served to the game (DriftGame `config_entries`). */
export type GameConfigKeySummary = {
  key: string;
  description: string;
  editors: string[];
  readOnly: boolean;
  /** 0 = DriftGame's built-in default (nothing stored yet). */
  activeVersion: number;
  activatedAt: string | null;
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
  api.post<{ message: string; data: { version: number } }>(
    `/admin/game-config/${key}/draft`,
    { payload, reason },
  );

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
