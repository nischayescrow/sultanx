/** DriftGame `config_entries` status, plus `default` for a key with nothing stored. */
export type ConfigEntryStatus = 'draft' | 'active' | 'retired' | 'default';

/** One row of DriftGame `GET /config/admin` (T35). */
export interface ConfigKeySummary {
  key: string;
  description: string;
  editors: string[];
  approval_rules: boolean;
  active_version: number;
  drafts: number;
}

/** One version as DriftGame's config admin API returns it (T35). */
export interface ConfigVersionView {
  key: string;
  version: number;
  status: ConfigEntryStatus;
  payload?: unknown;
  created_by: string | null;
  created_at: string | null;
  activated_by: string | null;
  activated_at: string | null;
  retired_at: string | null;
  reason: string | null;
  approved_by: string | null;
  approved_at: string | null;
  approval_reason: string | null;
  /** Why activating it needs LEAD approval; null when it does not. */
  approval_required: string | null;
}

/** The part of DriftGame `GET /config/client` the admin reads. */
export interface GameClientConfig {
  seasons: {
    current_season_id: number;
    list: Array<{ id: number; starts_at: string; ends_at: string }>;
  };
}
