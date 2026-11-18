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

/** One row of DriftGame `GET /reward/admin/weeks` (ADM-44, MF4). */
export interface DailyRewardWeekRow {
  iso_week: string;
  week_start: string;
  current: boolean;
  source: 'launch' | 'live_ops' | 'none';
  launch_week: number | null;
  day3: { item_id: string; name: string } | null;
  /** Day 5: the week's drop-car rental; `car_id` null = no car set yet. */
  day5: { car_id: string | null; minutes: number } | null;
  day7: { item_id: string; name: string } | null;
  warning: string | null;
}

/** Game `GET /reward-grant/admin/achievement-stats` (ADM-46, MF5). */
export type AchievementStats = {
  players: number;
  tier_rc: number;
  achievements: {
    id: string;
    tiers: {
      tier: number;
      threshold: number;
      title_id: string;
      players: number;
      pct: number;
    }[];
  }[];
  missing_titles: string[];
};

/** One row of DriftGame `GET /catalog` (M15 item master). */
export interface CatalogItemView {
  itemCode: string;
  assetType: string | null;
  name: string;
  rarity: string | null;
  source: string;
  hidden: boolean;
  neverSold: boolean;
  placeholder: boolean;
  carCode: string | null;
  kitSlot: string | null;
}
