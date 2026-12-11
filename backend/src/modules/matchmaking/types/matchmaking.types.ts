import type { BotPlateView } from '@/modules/match/types/match.types';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import type { RankRef } from '@/modules/match/types/match.types';

/**
 * Modes with an Auto Room queue today. Royal Chase and the DHC modes are
 * post-launch (GMS R22) and join when their match modes exist (P9 / G08).
 */
export const QUEUE_MODES = [
  GameModeCode.DRIFT_DUEL,
  GameModeCode.ELIMINATION,
] as const;
export type QueueMode = (typeof QUEUE_MODES)[number];

export const QUEUE_STATES = ['searching', 'matched', 'removed'] as const;
export type QueueState = (typeof QUEUE_STATES)[number];

export const QUEUE_POOLS = ['new', 'open'] as const;
export type QueuePool = (typeof QUEUE_POOLS)[number];

export const QUEUE_ERRORS = {
  MODE_NOT_QUEUED: 'MODE_NOT_QUEUED',
  MODE_UNAVAILABLE: 'MODE_UNAVAILABLE',
  MAINTENANCE: 'MAINTENANCE',
} as const;

/** Socket event carrying a {@link QueueView} on every state change. */
export const QUEUE_SOCKET_EVENT = 'matchmaking:update';

/** One Captain on the rival-found / versus screens (bots look the same, RA #30). */
export interface QueuePlayerView {
  player_id: string;
  display_name: string;
  level: number;
  rank: RankRef;
  /** Garage car key the Captain queued with; null = the client picks (AI car). */
  car: string | null;
  /**
   * A bot's display-only plate, fixed for the match, the same on every
   * client (Number Plate Economy #30); null for a Captain (their car syncs
   * its own plate).
   */
  plate: BotPlateView | null;
  you: boolean;
  /**
   * The Captain's equipped identity for the search / versus cards (Matchmaking
   * PLY-04 / 07 / 10, Rank Rewards TTL-013 "pre-race"): the same ids the profile,
   * friend and result cards send. An empty photo / photo frame / name frame is -1
   * (the client draws the admin's blank art, BF11), no title is null. A bot is
   * a leased bot account: its own equipped items.
   */
  photo_id: number;
  photo_frame_id: number;
  name_frame_id: number;
  title: { id: number; name: string } | null;
}

/**
 * `GET /matchmaking/queue` (also pushed as `matchmaking:update`).
 * - `idle`: not queued (never queued, left, or dropped after a disconnect:
 *   the client shows PLY-06c 'Search stopped').
 * - `searching`: PLY-04a / PLY-07a; `queued_at` drives the IN QUEUE timer.
 * - `matched`: rival found → join `fusion_session`, take the ticket.
 * - `removed`: PLY-03 'You have not been matched' (no penalty).
 */
export interface QueueView {
  state: 'idle' | QueueState;
  mode: QueueMode | null;
  queued_at: number | null;
  server_time: number;
  /**
   * PLY-07a 'CAPTAINS n/5' (PLY-10b/c/d too): you plus the other Captains searching this mode in your pool now,
   * capped below the match size (a full group forms at once). Null unless searching.
   */
  fill: { in: number; of: number } | null;
  // No new-player pool field: the pool is server-only and never shown
  // (Room System Rules #3, Server Backend Rules #3; GDD 2026-12-11).
  /** True after a matched Captain left before the start (searching again). */
  requeued: boolean;
  match: {
    match_id: string;
    fusion_session: string;
    /** Slots the master fills with AI at start (`POST /matches/:id/start`). */
    ai_fill: number;
    players: QueuePlayerView[];
  } | null;
  removed: { code: string } | null;
  /**
   * Lobby Config #29 (key `matchmaking`): poll every `poll_s`; a search
   * silent for `silent_s` is dropped; 'Search stopped' when the race has not
   * arrived `search_stopped_s` after the countdown.
   */
  timings: { poll_s: number; silent_s: number; search_stopped_s: number };
}
