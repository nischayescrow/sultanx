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
  /** BF68 B2: the live version this draft was made from; null when not stored. */
  base_version?: number | null;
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

/** Game `GET /analytics/admin/ab-exposures` (M26 ADM-33 / 35). */
export interface AbExposureReport {
  days: string[];
  experiments: {
    exp_id: string;
    variants: {
      id: string;
      control: boolean;
      weight_bp: number;
      exposed: number;
      daily: number[];
    }[];
    holdout: number;
    total: number;
    srm: { chi_sq: number; df: number; p: number; fail: boolean } | null;
  }[];
}

/** ADM-12 deal row priced by the game (sale price rounded down to 10 RG). */
export interface StoreDealRow {
  itemCode: string;
  pct: number;
  listRg: number | null;
  priceRg: number | null;
}

/** DriftGame `GET /config/admin/lobby-backgrounds` (ADM-51, BF42). */
export interface LobbyBackgroundsView {
  /** Backgrounds in the build (key + name), the default first. */
  backgrounds: { key: string; name: string }[];
  default_key: string;
  version: number;
  live: {
    key: string;
    source: 'schedule' | 'manual';
    schedule_id: string | null;
    ends_at: string | null;
  };
  next: { id: string; key: string; start_at: string; end_at: string } | null;
  now: string;
}

/** Game `GET /store/admin/deals`. */
export interface StoreDealsOverview {
  now: string;
  day: string;
  rgCatalog: number;
  onDeal: number;
  sharePct: number;
  shareCapPct: number;
  dailyDeal: (StoreDealRow & { endsAt: string }) | null;
  sale: {
    id: string;
    name: string;
    endsAt: string;
    items: StoreDealRow[];
  } | null;
  bundlesEnabled: boolean;
  nextSale: {
    id: string;
    name: string;
    startsAt: string;
    endsAt: string;
    items: number;
  } | null;
}

/** Game `GET /store/admin/deal-check`. */
export interface StoreDealCheck {
  itemCode: string;
  listRg: number | null;
  priceRg: number | null;
  shareAfterPct: number;
  shareCapPct: number;
  checks: { id: string; ok: boolean; text: string }[];
  ok: boolean;
}

export interface RetroItem {
  itemCode: string;
  name: string;
  rarity: string | null;
  category: string;
}

/** Game `GET /store/admin/retro` (ADM-13 Friday retro). */
export interface StoreRetro {
  now: string;
  /** The next drop week the curated pick is for. */
  weekOf: string;
  cycle: number;
  pools: {
    cars: number;
    carCap: number;
    accessories: number;
    accessoryCap: number;
  };
  guaranteeDays: number;
  coveragePct: number;
  longestUnseen: { itemCode: string; days: number; never: boolean } | null;
  coverageAlarm: (RetroItem & { days: number; never: boolean })[];
  curated: (RetroItem & {
    wishlists: number;
    testDrives: number;
    itemViews: number;
    picked: boolean;
  })[];
  pick: { mirage: string | null; curated: string[] } | null;
  mirageDefault: string | null;
  restCandidates: (RetroItem & {
    buysPer1k: number;
    /** Surfacing #20: why the item is never rested; null = it may rest. */
    protected: 'new' | 'earned_edition' | 'live_deal' | null;
  })[];
  redropPicks: (RetroItem & {
    votes: number;
    freeVotes: number;
    rentals: number;
    restedAt: string;
    vetoed: boolean;
    vetoedLastMonth: boolean;
  })[];
  /** GST month a Veto is recorded under (`store.redrop_vetoes`). */
  vetoMonth: string;
  resting: number;
}

/** Game `GET /admin/overview` (ADM-02 Overview · Live status). */
export interface AdminOverview {
  now: string;
  kpis: {
    modes: { live: number; total: number; codes: string[] };
    maintenance: {
      phase: 'none' | 'scheduled' | 'warning' | 'active';
      kind: 'scheduled' | 'emergency' | null;
      start_at: string | null;
    };
    versions: { msv: number | null; recommended: number | null };
    prosperity: { index: number };
    push: { global_enabled: boolean };
    experiments: { running: number; paused: number };
  };
  queues: { key: string; open: number; oldest_at: string | null }[];
}

/** Game `GET /admin/overview/live` (BF34a #1: ADM-03c / ADM-08b), counts only. */
export interface LiveCounts {
  at: string;
  ttl_s: number;
  modes: {
    mode: string;
    in_queue: number;
    matches_forming: number;
    matches_running: number;
    custom_rooms_not_started: number;
    custom_rooms_running: number;
  }[];
  totals: {
    active_sessions: number;
    in_queue: number;
    matches_running: number;
    open_custom_rooms: number;
  };
}

/** Game `GET /leaderboard/admin/settings` (ADM-50, view-only). */
export interface LeaderboardSettings {
  seasonal: {
    min_matches: number;
    top: number;
    window: number;
    percent_min_qualified: number;
    refresh_s: number;
  };
  stats: { min_matches: number; refresh_s: number };
  crew: { min_members: number };
  thresholds: { rank: number; rxp: number }[];
}
