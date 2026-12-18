import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import type { MatchRoomKind } from '@/modules/config/mode-gate.service';
import type { RankName } from '@/modules/config/keys/rank.schema';
import type { ScoringWindow } from '@/modules/scoring/scoring.types';
import type { RankLadderSnapshot } from '@/modules/player-rank-state/rank-progression.engine';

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
  /**
   * A queued Captain left (or never arrived) before the start: the match does
   * not start short and the others are re-queued (GMS R37, EL-R19).
   */
  LEFT_BEFORE_START = 'left_before_start',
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
  /**
   * Bot slots: the display-only shop-style plate the car shows, fixed for
   * the match and the same on every client (Number Plate Economy #30).
   */
  plate?: BotPlateView;
}

/** A bot's plate (Number Plate Economy #30): GCC country, code letter, 5-digit number. */
export interface BotPlateView {
  country: string;
  code: string;
  number: string;
}

/** Contract `StartResponse`. */
export interface StartResponse {
  match_id: string;
  status: 'live' | 'cancelled';
  started_at: number;
  ends_at: number | null;
  roster: RosterEntry[];
}

/**
 * `POST /matches/:id/rejoin`: the same ticket plus the tick to resume at
 * (BF22: also what a relaunched app needs to find its race again).
 */
export interface RejoinResponse extends TicketResponse {
  status: MatchStatus;
  resume_tick: number;
  server_time: number;
  /** The Fusion session to join again; null for a solo match. */
  fusion_session: string | null;
  /** Match clock (ms, server time); null before the start. */
  started_at: number | null;
  ends_at: number | null;
  /** Elimination cuts decided so far (the ones missed while away); [] otherwise. */
  cuts: RejoinCutView[];
}

/** A decided Elimination cut, as `POST /matches/:id/cuts/:window` returns it. */
export interface RejoinCutView {
  window: number;
  end_tick: number;
  cut: number[];
  position: number | null;
  draw: boolean;
  match_over: boolean;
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
    /** `from_exp + base_pay`, before the Prosperity Index. */
    base: number;
    /** floor(final EXP ÷ 5). */
    from_exp?: number;
    /** Base pay per completed Drift Duel / Elimination match (0 on a quit or disconnect). */
    base_pay?: number;
    /** `from_exp` paid: floor(from_exp × index) (Tycoon #13, each line rounded down). */
    from_exp_paid?: number;
    /** `base_pay` paid: floor(base_pay × index); from_exp_paid + base_pay_paid = granted. */
    base_pay_paid?: number;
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
  rxp: RxpBlockView | null;
  standings: {
    slot: number;
    player_id: string;
    display_name: string;
    drift_points: number;
    position: number | null;
    /** Rank at the match start (bots carry the Captain's rank, RA #30). G06. */
    rank?: string;
    /** True for a leased bot seat. G06. */
    bot?: boolean;
    /** Captain Level before this match's LXP (null when unknown). G06. */
    level?: number | null;
    /**
     * Result-card identity (G06; Rank Rewards TTL-013 "post-match"): the
     * photo, photo frame and name frame equipped at settle; -1 = none (BF10;
     * 0 is a real item). Absent on results settled before this field.
     */
    photo_id?: number;
    photo_frame_id?: number;
    name_frame_id?: number;
    /** The equipped Player Title (name from the item master); null = none. */
    title?: { id: number; name: string } | null;
    /** The car selected in the Garage (model name from the item master); null = none. */
    car?: { car_id: number; skin_id: number | null; name: string } | null;
  }[];
  /** BF11: the placeholder a -1 photo / photo frame on the cards shows (art keys, config `starter`). */
  blank_art?: { photo: string; photo_frame: string };
  /**
   * The identity of the Captain this result belongs to (same fields as a
   * standings row): Training / Drift Club results have no standings row for
   * the summary card (PST-11 / PST-12), so the card reads this.
   */
  identity?: {
    photo_id: number;
    photo_frame_id: number;
    name_frame_id: number;
    title: { id: number; name: string } | null;
    car: { car_id: number; skin_id: number | null; name: string } | null;
  };
  /**
   * G06 post-match steps (PST-05/06/07/09/19/22): what this match changed.
   * Null until paid; empty lists when a system did not change.
   */
  progress?: MatchProgressView | null;
  /** G04: the Drift Club room visit (PST-12); absent for other modes. */
  club?: MatchClubView | null;
}

/** Drift Club session summary (PST-12, G04). RC was paid live per challenge. */
export interface MatchClubView {
  public: boolean;
  /** Challenges this Captain was in the room for at their end. */
  challenges_played: number;
  won: number;
  second: number;
  third: number;
  /** RC paid in this visit counted toward the daily cap (after the Prosperity Index, Drift Club #9). */
  rc_counted: number;
  /** RC paid in this visit (× Prosperity Index). */
  rc_granted: number;
  prosperity_index: number;
  /** Today's counted RC before and after this visit (cap 30, DC-R9). */
  rc_before: number;
  rc_today: number;
  cap: number;
  time_s: number;
  photos: number;
  /** The visit ended because the room time ran out (#63: PST-12b ROOM TIME ENDED). */
  room_ended: boolean;
}

/** One Captain Level snapshot (Level Rewards R1: level N → N+1 costs 100 × N). */
export interface LevelSnapView {
  level: number;
  /** LXP inside the current level. */
  xp: number;
  /** LXP the current level needs (0 at the cap). */
  need: number;
  total_xp: number;
  is_max: boolean;
}

export interface MatchProgressView {
  level: {
    before: LevelSnapView;
    after: LevelSnapView;
    /** Every level reached by this match: +RC and the level item (R9). */
    ups: {
      level: number;
      rc: number | null;
      item_code: string | null;
      category: string | null;
      rarity: string | null;
      /**
       * BF71 (Level Rewards #14): the item doesn't exist yet. The level-up
       * screen says "Coming soon"; the item comes later by itself.
       */
      item_pending: boolean;
    }[];
  } | null;
  /** Achievement counters this match moved (Auto Rooms only, R3/R6). */
  achievements: {
    id: string;
    task_key: string;
    before: number;
    after: number;
    thresholds: number[];
    titles: string[];
    tier_before: number;
    tier_after: number;
    /** Tiers first reached in this match: title + RC (R1/R2). */
    grants: {
      tier: number;
      tier_name: string;
      title_id: string;
      rc: number | null;
    }[];
  }[];
  /** Missions whose progress this match changed (PST-09). */
  missions: {
    mission_id: number;
    /** daily | weekly (PST-09 tag pill). */
    cadence: 'daily' | 'weekly';
    task: string;
    text: string;
    before: number;
    after: number;
    target: number;
    completed: boolean;
    reward: { name: string; quantity: number; asset_type: string } | null;
    /** BPXP this mission put on the active Battle Pass (M23). */
    bpxp: number | null;
  }[];
  /**
   * Live Events missions this match moved (M24, PRG-12e); their BPXP is in
   * `bpxp`. Optional: older stored blocks have none.
   */
  event_missions?: {
    event_id: string;
    mission_id: string;
    task: string;
    text: string;
    before: number;
    after: number;
    target: number;
    completed: boolean;
    bpxp: number | null;
    item: string | null;
  }[];
  /** Full-rank promotion payout (Rank Rewards R1/R3). */
  rank_reward: {
    rank: string;
    rc: number | null;
    item_code: string | null;
  } | null;
  /**
   * BPXP this match put on the active Battle Pass (M23: the auto-claimed
   * missions' BPXP, PST-10 Pass step); null when none (no pass, nothing done).
   */
  bpxp: number | null;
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

export type RxpLineId =
  | 'BASE'
  | 'RANK_DIFF'
  | 'DP'
  | 'SINGLE_DRIFT'
  | 'SPEED'
  | 'STREAK'
  | 'FINAL3'
  | 'OUTLAST_HIGHER'
  | 'OUTLAST_SAME'
  | 'QUIT'
  | 'DISCONNECT'
  | 'FLOOR';

export interface RankStateView {
  rank: RankName;
  sub_tier: number | null;
  rank_xp: number;
  /** RXP of the current sub-tier (rank config; the G06 Rank step bar). */
  need?: number | null;
}

/** Contract `RxpBlock`. */
export interface RxpBlockView {
  lines: { id: RxpLineId; rxp: number; note?: string }[];
  total: number;
  before: RankStateView;
  after: RankStateView;
  promoted: null | 'sub_tier' | 'full_rank';
}

/** Bot account behind an AI slot (server only, Handoff D2). */
export interface MatchBotSlot {
  slot: number;
  userId: string;
  seed: number;
  profile: RankName;
  /** Picked at the lease (BF8; absent on older rows). */
  plate?: BotPlateView;
}

/** A bot leased by the matchmaking queue when it formed the match (G02). */
export interface QueuedBot extends MatchBotSlot {
  playerId: string;
  displayName: string;
}

/**
 * Set on a match formed by the matchmaking queue (G02): only the reserved
 * Captains may take tickets, and the start uses exactly the bots leased at
 * formation (`ai_fill` = `bots.length`).
 */
export interface MatchQueueInfo {
  formedAt: Date;
  reserved: string[];
  bots: QueuedBot[];
  /** Rank the bots are shown at (the longest-waiting human, RA #30). */
  botRank: RankRef;
  /** Set on cancel: Captains who left or never arrived (not re-queued). */
  left?: string[];
}

/**
 * Drift Club room clock (G04). Every match record of one Fusion room shares
 * it, so the Micro Challenge slots stay the same when the room rolls onto a
 * new record after 8 visits (8 telemetry slots per record).
 */
export interface ClubRoomInfo {
  /** Room start: slot k's challenge runs [epoch + roam + k × cycle, + challenge). */
  epoch: Date;
  challenge_s: number;
  roam_s: number;
  /**
   * Room Timer (Drift Club #59): when the room closes for everyone, pinned at
   * creation (Auto) or the Host's Start (Custom) from `lobby.club.room_min`.
   * Absent on rooms created before MF9 (no timer).
   */
  ends_at?: Date | null;
}

/** One live Elimination cut decision (T19). */
export interface MatchCutRecord {
  window: number;
  end_tick: number;
  cut: number[];
  position: number | null;
  draw: boolean;
  match_over: boolean;
  decided_at: Date;
}

export type SettlementState = 'settling' | 'settled' | 'held' | 'voided';

/**
 * Server settlement of one participant (T22). `result` is the contract
 * `MatchResult` body; `steps` records the fan-out already done so a retry
 * never repeats one (ledger grants are idempotent by key on their own).
 */
export interface ParticipantSettlement {
  state: SettlementState;
  claimedAt: Date;
  settledAt: Date | null;
  verdict: string;
  /** Rewards were paid (settled, or a held result released). */
  paid: boolean;
  steps: string[];
  outcome: 'win' | 'loss' | 'draw' | null;
  position: number | null;
  /** completed | quit | disconnect (rewards view of the exit). */
  rewardExit: 'completed' | 'quit' | 'disconnect';
  /** Wins (1st places) in a row this play session after this match (MO-02, RA F#7). */
  streakAfter: number;
  /** EB-01 paid by this match. */
  firstOfDay: boolean;
  /** SR1 (Mission Machine R1): match_start → match_end or eliminated_at. */
  matchStartAt: Date | null;
  matchEndAt: Date | null;
  eliminatedAt: Date | null;
  /**
   * G06: the Captain Level bar before this match's LXP, written before the
   * grant so a settle retry after the grant still shows the level-up.
   */
  levelBefore?: LevelSnapView | null;
  /**
   * M28 R2: the rank ladder before this match's RXP (and its season), written
   * before the rank write so a settle retry after it shows the same rank
   * result. The rank row's `rankedMatchIds` says whether the write happened.
   */
  rankBefore?: (RankLadderSnapshot & { seasonId: number }) | null;
  result: Omit<MatchResultView, 'status' | 'notice' | 'match_id' | 'mode'>;
  /**
   * BF73 (Rank Algorithm #29): set when the other Drift Duel Captain was
   * voided after this result was paid. The fields above then hold the
   * corrected result. Server only.
   */
  correction?: DuelCorrection | null;
}

/** What a match result paid, before a late void corrected it (BF73). */
export interface DuelCorrection {
  at: Date;
  /** The result as it was first paid. */
  from: Pick<ParticipantSettlement, 'outcome' | 'position' | 'streakAfter'> &
    Pick<MatchResultView, 'exp' | 'rc' | 'lxp' | 'rxp'>;
  /** What a win against 0 pays on top of it. */
  add: CorrectionAmounts;
  /** What was really added so far. */
  added: CorrectionAmounts;
}

export interface CorrectionAmounts {
  /** Match EXP. */
  exp: number;
  /** RC, after the Prosperity Index the match was paid with. */
  rc: number;
  lxp: number;
  /** RXP on the season ladder. */
  rxp: number;
  /** Rank XP on the daily / weekly / season board counters. */
  board: number;
}
