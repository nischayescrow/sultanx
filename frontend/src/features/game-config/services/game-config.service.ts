import api from "../../../lib/api";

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
