import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import type { MatchRoomKind } from '@/modules/config/mode-gate.service';
import type { RankName } from '@/modules/config/keys/rank.schema';
import type { ScoringWindow } from '@/modules/scoring/scoring.types';

export type { MatchRoomKind };

/** Modes the match contract v1 accepts (`Mode`). */
export const MATCH_MODES = [
  GameModeCode.DRIFT_DUEL,
  GameModeCode.ELIMINATION,
  GameModeCode.DRIFT_CLUB,
  GameModeCode.TRAINING,
] as const;

export type MatchMode = (typeof MATCH_MODES)[number];

export const MATCH_ROOM_KINDS: readonly MatchRoomKind[] = [
  'auto',
  'custom',
  'solo',
];

/** `open → live → ended → scoring → settled | cancelled` (P1 T13). */
export enum MatchStatus {
  OPEN = 'open',
  LIVE = 'live',
  ENDED = 'ended',
  SCORING = 'scoring',
  SETTLED = 'settled',
  CANCELLED = 'cancelled',
}

/** How a participant left. `disconnected` and `eliminated` are server-decided. */
export enum ParticipantExit {
  FINISHED = 'finished',
  QUIT = 'quit',
  DISCONNECTED = 'disconnected',
  ELIMINATED = 'eliminated',
}

export enum MatchCancelReason {
  /** Roster below the mode size at start (A-10: no opponent is not a win). */
  SHORT_ROSTER = 'short_roster',
  /** Nobody called start before the start window closed. */
  NOT_STARTED = 'not_started',
  /** Every player left the lobby before start. */
  ABANDONED = 'abandoned',
}

export interface RankRef {
  rank: RankName;
  sub_tier: number | null;
}

/** Contract `TicketClaims`. */
export interface TicketClaims {
  v: 1;
  ticket_id: string;
  match_id: string;
  user_id: string;
  slot: number;
  mode: MatchMode;
  room_kind: MatchRoomKind;
  ranked: boolean;
  progression: boolean;
  play_session_id: string;
  issued_at: number;
  expires_at: number;
  server_time: number;
  bot_fill_at: number | null;
  tick_hz: number;
  batch_max_ticks: number;
  observe_hz: number;
  duration_s: number | null;
  windows: ScoringWindow[];
  config: PinnedMatchConfig;
}

/** Contract `TicketClaims.config`: versions pinned by the first ticket. */
export interface PinnedMatchConfig {
  snapshot_id: string;
  scoring_v: number;
  rewards_v: number;
  rank_v: number;
  physics_v: number;
}

/** Contract `TicketResponse`. */
export interface TicketResponse {
  ticket: string;
  /** base64 HMAC-SHA256(MATCH_TICKET_SECRET, ticket_id); never stored. */
  telemetry_key: string;
  claims: TicketClaims;
}

/** Contract `RosterEntry`. */
export interface RosterEntry {
  slot: number;
  player_id: string;
  display_name: string;
  rank: RankRef;
  /** Only on slots the master simulates. Never shown in the UI (H-D2). */
  ai?: { seed: number; profile: string };
}

/** Contract `StartResponse`. */
export interface StartResponse {
  match_id: string;
  status: 'live' | 'cancelled';
  started_at: number;
  ends_at: number | null;
  roster: RosterEntry[];
}

/** `POST /matches/:id/rejoin`: the same ticket plus the tick to resume at. */
export interface RejoinResponse extends TicketResponse {
  status: MatchStatus;
  resume_tick: number;
  server_time: number;
}

/** `POST /matches/:id/finish` → 202. */
export interface FinishResponse {
  match_id: string;
  status: 'pending';
  exit: ParticipantExit;
}

/** Contract `MatchStats`. */
export interface MatchStatsView {
  drift_points: number;
  longest_drift_ms: number;
  peak_drift_speed_dkmh: number;
  best_single_drift: number;
  drift_count: number;
  drift_ms: number;
  active_ms: number;
}

/** Contract `MatchResult` (the settlement fills it in T22). */
export interface MatchResultView {
  match_id: string;
  mode: MatchMode;
  status: 'pending' | 'settled' | 'held' | 'voided' | 'cancelled';
  notice: null | 'validation_issue' | 'under_review';
  outcome: null | 'win' | 'loss' | 'draw';
  position: number | null;
  exit: ParticipantExit;
  stats: MatchStatsView;
  exp: {
    lines: {
      id: string;
      input: number | string | boolean | null;
      exp: number;
    }[];
    base: number;
    position_multiplier_pct: number;
    final: number;
  };
  rc: {
    base: number;
    prosperity_index: number;
    granted: number;
    cap?: number | null;
    today?: number | null;
  };
  lxp: {
    base: number;
    multiplier: number;
    granted: number;
    cap?: number | null;
    today?: number | null;
  };
  rxp: null;
  standings: {
    slot: number;
    player_id: string;
    display_name: string;
    drift_points: number;
    position: number | null;
  }[];
}

/** One participant as seen by telemetry and anti-cheat. */
export interface MatchParticipantView {
  slot: number;
  userId: string;
  ticketId: string;
  joinTick: number;
  exit: ParticipantExit | null;
  lastSeq: number | null;
  clientSummary: ClientSummary | null;
  rejoins: { at: Date; tick: number }[];
  ingestFlags: { reason: string; seq: number | null; at: Date }[];
}

export interface ClientSummary {
  drift_points: number;
  longest_drift_ms: number;
  peak_drift_speed_dkmh: number;
  best_single_drift: number;
  position?: number | null;
}
