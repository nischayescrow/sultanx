import type { FriendRelation } from '../../friend-req/types/friends.types';
import type { BlankArtView } from '../../config/keys/starter.schema';

/** Modes with Statistics (Stats & History rule #1). */
export type ProfileStatsMode = 'duel' | 'elimination';

/** Modes with a Match History tab at launch (rule #5). */
export type ProfileHistoryMode = 'duel' | 'elimination' | 'club';

/** Game mode identities in `gamemodes` for each profile mode. */
export const PROFILE_MODE_IDENTITY: Record<ProfileHistoryMode, string> = {
  duel: 'DriftDual',
  elimination: 'Eliminate',
  club: 'FreeToPlay',
};

/**
 * The one profile read model (M09): Mini-Card (SOC-01), own (SOC-02) and other
 * (SOC-03) profile, Fortune (ECO-03). Server values only; balances and Rename
 * Cards owner-only.
 */
export type ProfileView = {
  player_id: string;
  username: string;
  is_self: boolean;
  character_id: number | null;
  /** Equipped photo / photo frame / name frame asset ids; -1 = none (BF10; 0 is a real item). */
  photo_id: number;
  photo_frame_id: number;
  name_frame_id: number;
  /**
   * BF11: the default blank image (admin config `starter`) a -1 photo / photo
   * frame shows: art keys, not items (Garage System › Starter Loadout).
   */
  blank_art: BlankArtView;
  title: { id: number; name: string } | null;
  /** `emblemId`: the crew's equipped emblem, drawn beside the tag (Crew #7, Ashish 2026-12-03). */
  crew: { id: string; tag: string; name: string; emblemId: number } | null;
  level: {
    level: number;
    level_target: number;
    total_xp: number;
    current_base_xp: number;
    fill: number;
    is_max_level: boolean;
  };
  rank: {
    rank_id: number;
    name: string;
    sub_tier: number;
    next_rank_id: number | null;
    next_name: string | null;
  };
  fortune: number;
  balances: { rc: number; rg: number } | null;
  /** Rename Cards held; null on another Captain's profile. */
  rename_cards: number | null;
  /**
   * The car selected in the Garage (Profile #7) and the plate it wears there:
   * an owned plate or the shared default; null with no car selected.
   */
  car: {
    car_id: number | null;
    skin_id: number | null;
    plate: {
      display: string;
      country: string | null;
      is_default: boolean;
    } | null;
  };
  live_status: number;
  /** Your relation to this Captain (Friend R10); null on your own profile. */
  relation: FriendRelation | null;
  /**
   * Recently renamed (Profile #19; M21): the ↺ next to the name for 7 days
   * after a switch or rename; `previous` is shown on tap ("Previously: …").
   * Null otherwise, and never for a name removed by moderation.
   */
  renamed: { previous: string; at: string } | null;
};

export type ProfileStatsView = {
  mode: ProfileStatsMode;
  /** Season id on the `season_calendar` list; null = All-Time. */
  season: number | null;
  matches: number;
  wins: number;
  /** Whole percent, wins ÷ matches. */
  win_rate: number;
  /** Elimination only: share of finishes in the top 3 (whole percent). */
  top3_rate: number | null;
  /** Elimination only: count of 1st–5th finishes. */
  positions: { position: number; count: number }[] | null;
  streak_current: number;
  streak_best: number;
  high_score: number;
  /** Seconds, one decimal. */
  longest_drift_s: number;
  /**
   * SOC-06d season list: the current season, then the past seasons this Captain played a ranked match in, newest
   * first (`season_calendar` ids). `name` stays null until season names are decided (shown as SEASON [N]).
   */
  seasons?: { season_id: number; name: string | null; current: boolean }[];
};

export type ProfileHistoryRow = {
  match_id: string;
  /** Match start, ISO-8601 UTC. */
  started_at: string | null;
  result: 'win' | 'loss' | 'place' | 'abandoned' | 'session';
  /**
   * BF71: a Drift Duel that ended level (Match History › Result "WIN, LOSS or
   * DRAW"). `result` stays 'win' on such a row: a game build that does not
   * know this field draws an unknown result as a Drift Club session.
   */
  draw: boolean;
  /**
   * BF84 · Statistics & History #13 (Anti-Cheat #12): the Captain's own
   * result in this match was voided, after or before it was paid. The row
   * reads 'NOT COUNTED' with no points or rewards (they are 0 here); `result`
   * stays as it was, for game builds that do not know this field. The other
   * Captain's row shows the corrected win (Rank Algorithm #29, BF73).
   */
  voided: boolean;
  position: number | null;
  players: number | null;
  last_place: boolean;
  drift_pts: number | null;
  longest_s: number | null;
  peak_speed: number | null;
  /** Signed RXP change; null = '—' (unranked, friendly). */
  rxp: number | null;
  /** RC earned; null = '—' (friendly, abandoned). */
  rc: number | null;
  friendly: boolean;
  session_min: number | null;
};

export type ProfileHistoryView = {
  mode: ProfileHistoryMode;
  source: 'matchmaking' | 'custom';
  rows: ProfileHistoryRow[];
};
