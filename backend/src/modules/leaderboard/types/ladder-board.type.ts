import type { BlankArtView } from '@/modules/config/keys/starter.schema';
/** M14 board ids on `GET /leaderboard/table?board=` (PRG-14/15/16/19/20/22). */
export type LadderBoardId = 'seasonal' | 'friends' | 'duel' | 'elimination';

/** R15 stat boards per mode. */
export type LadderStatId = 'high_score' | 'longest_drift' | 'win_streak';

/** R16 stat board tabs. */
export type LadderStatScope = 'season' | 'all';

/** One board row. Server values only; `value` is null on others' rows while A23 hides RXP. */
export type LadderRowView = {
  player_id: string;
  /** 1-based place; null = not placed (Qualifying, or not on a stat board yet). */
  position: number | null;
  name: string;
  deleted: boolean;
  photo_id: number;
  photo_frame_id: number;
  name_frame_id: number;
  title: { id: number; name: string } | null;
  crew_tag: string | null;
  /** The crew's emblem beside the tag (Ashish 2026-12-03 Crew #7); null without a crew. */
  crew_emblem_id: number | null;
  /** R7: current rank icon (rank id, Sultan X = 1) and sub-tier. */
  rank_id: number;
  sub_tier: number;
  /** RXP (Seasonal / Friends) or the stat value (stat boards: points, seconds, wins). */
  value: number | null;
  is_self: boolean;
  /** Friends board (R3): fewer than 5 ranked matches this season. */
  qualifying: boolean;
  /** Ranked matches this season, on a Qualifying Friends row only ("QUALIFYING · 2/5"). */
  matches?: number;
  live_status: number;
};

export type LadderSelfView = LadderRowView & {
  /** R6: null = hidden (under 1,000 qualified, or not placed). */
  top_percent: number | null;
  /** Ranked matches this season (Seasonal / Friends) or in the mode (stat boards). */
  matches: number;
  matches_needed: number;
};

export type LadderBoardView = {
  board: LadderBoardId;
  stat: LadderStatId | null;
  scope: LadderStatScope | null;
  season: { season_id: number; name: string; ends_at: string } | null;
  /**
   * Always false on Seasonal / Friends (Leaderboards #35: others' rows carry
   * no `value`, only the own row); true on the mode stat boards.
   */
  show_others_value: boolean;
  /**
   * Leaderboards #36: the blank placeholder's art keys (config `starter`) for
   * rows with an empty photo / photo frame (-1); set on every board read.
   */
  blank_art?: BlankArtView;
  /** Captains placed on this board. */
  qualified: number;
  /** When the snapshot behind `top` / `around` was built (R19–21). */
  refreshed_at: string;
  refresh_s: number;
  /** R4: Top 100 (Friends: every row). */
  top: LadderRowView[];
  /** Own row, live (R19 'own row updates instantly'). */
  self: LadderSelfView;
  /** R4: 25 above and below the own row when it sits below the Top 100. */
  around: LadderRowView[];
  /** Friends board (R5): false = 'Add friends' prompt. */
  has_friends: boolean | null;
  /** R8: search result; `found` null = 'No player found'. */
  search: {
    query: string;
    found: LadderRowView | null;
    rows: LadderRowView[];
  } | null;
};
