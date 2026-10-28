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

/** `GET /matches/:id/club`. */
export interface ClubView {
  room: string;
  public: boolean;
  server_time: number;
  /** Room clock start, ms: slot k runs [epoch + roam + k × (roam + challenge), + challenge). */
  epoch: number;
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
}

/** `MatchResult.club` (PST-12 Drift Club session summary). */
export type ClubSessionView = MatchClubView;
