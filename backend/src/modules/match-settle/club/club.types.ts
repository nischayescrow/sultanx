import type { MatchClubView } from '@/modules/match/types/match.types';
import type { ClubSlotKind, ClubSlotState } from '../schemas/club-slot.schema';

/** Daily counter of Drift Club challenge RC (base units, Riyadh day; DC-R9). */
export const CLUB_RC_CAP_KEY = 'club_rc';

/**
 * Engineering placeholder: how long a challenge result waits for every
 * Captain's telemetry to reach the challenge end (5 s batches + upload).
 */
export const CLUB_SETTLE_TIMEOUT_MS = 8_000;

export const CLUB_ERRORS = {
  NOT_CLUB: 'CLUB_NOT_CLUB',
  BAD_SLOT: 'CLUB_BAD_SLOT',
  TOO_EARLY: 'CLUB_TOO_EARLY',
  PENDING: 'CLUB_PENDING',
  CAR_UNKNOWN: 'CLUB_CAR_UNKNOWN',
  CAR_LOCKED: 'CLUB_CAR_LOCKED',
  CAR_TAKEN: 'CLUB_CAR_TAKEN',
  CAR_NOT_HELD: 'CLUB_CAR_NOT_HELD',
  SEAT_TAKEN: 'CLUB_SEAT_TAKEN',
  NO_DRIVER: 'CLUB_RIDE_NO_DRIVER',
} as const;

/** One challenge / Car Grab slot of the room (HUD-13, HUD-14). */
export interface ClubSlotView {
  slot: number;
  /** null: a Car Grab candidate not decided yet (decided at `announce_at`). */
  kind: ClubSlotKind | null;
  /** CH-01 / CH-02; null for a Car Grab. */
  challenge_id: string | null;
  /** Car Grab: `club_car_grab.car_stack` entry and its index. */
  car: string | null;
  car_index: number | null;
  grab_candidate: boolean;
  /** Car Grab announce (spawn − `announce_lead_s`), ms; null when not a candidate. */
  announce_at: number | null;
  /** Challenge start / Car Grab spawn, ms. */
  starts_at: number;
  ends_at: number;
  state: ClubSlotState | null;
  /** After the end (`POST …/club/slots/:slot`). */
  result?: {
    paid: boolean;
    humans: number;
    /** This Captain was in the room at the end (took part). */
    entered: boolean;
    rows: {
      position: number;
      display_name: string;
      /** CH-01 ms, CH-02 points. */
      value: number;
      prize_rc: number;
      granted_rc: number;
      me: boolean;
    }[];
    me: {
      position: number;
      value: number;
      prize_rc: number;
      granted_rc: number;
      capped: boolean;
      /** Placed, but anti-cheat held the prize (only shown to this Captain). */
      withheld: boolean;
    } | null;
    rc: { today: number; cap: number; capped: boolean };
  };
}

/** `GET /matches/:id/club/slots/:slot/live` (HUD-13c standings so far). */
export interface ClubLiveView {
  slot: number;
  challenge_id: string | null;
  rows: {
    position: number;
    display_name: string;
    value: number;
    /** What this place would win now (0 when the room does not pay). */
    prize_rc: number;
    me: boolean;
  }[];
}

/** `GET /matches/:id/club`. */
export interface ClubView {
  room: string;
  public: boolean;
  server_time: number;
  /** Room clock start, ms: slot k runs [epoch + roam + k × (roam + challenge), + challenge). */
  epoch: number;
  /**
   * This match record's tick 0 (ms) and this ticket's first tick: a Captain
   * who joins a live room streams telemetry from `join_tick`
   * (tick n = `started_at` + n × 50 ms).
   */
  started_at: number;
  join_tick: number;
  challenge_s: number;
  roam_s: number;
  room_size: number;
  /** Human Captains in the room now. */
  humans: number;
  prizes_rc: number[];
  min_humans: number;
  grab: {
    slot_frequency: number;
    announce_lead_s: number;
    min_room_players: number;
    winner_delay_enabled: boolean;
  };
  rc: { today: number; cap: number; capped: boolean };
  /** The slot running now (or next during free roam) and the one after. */
  slots: ClubSlotView[];
  /**
   * Human Captains in the room now (every record), oldest first: the players
   * list (HUD-06d) loads each card by `player_id` (GET /profile/:playerId).
   */
  players: {
    user_id: string;
    player_id: string;
    display_name: string;
    joined_at: number;
  }[];
}

/** `MatchResult.club` (PST-12 Drift Club session summary). */
export type ClubSessionView = MatchClubView;

/**
 * A car of the room (Drift Club Rules #22–25, #30–38): a Captain's own car
 * `home:<playerId>` or the Car Grab spawn car of a slot `grab:<slot>`.
 * Holders and drivers are 10-digit Player IDs (what the room's Photon players carry).
 */
export type ClubCarAction = 'enter' | 'exit' | 'lock' | 'unlock';

/** `POST /matches/:id/club/car`: the server's answer to an Exit / Enter / Lock. */
export interface ClubCarView {
  car: string;
  action: ClubCarAction;
  /** Who holds the car's key now; '' = open (anyone may enter). */
  holder: string;
  /** The Captain in the driver seat now; '' = nobody. */
  driver: string;
  /** The Captain in the passenger seat now (Rules #39–47); '' = nobody. */
  passenger: string;
  /** The car whose key this Captain gave up (one-key rule #24), or null. */
  released: string | null;
}
