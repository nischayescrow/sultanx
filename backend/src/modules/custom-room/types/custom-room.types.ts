import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import type { FriendCard } from '@/modules/friend-req/types/friends.types';

/**
 * Custom Rooms (G05, Room System R2/R4–R26/R33, Delta B11). Modes with a
 * match contract today; Royal Chase and DHC rooms come with those modes
 * (their tabs show Locked, ROOM-01).
 */
export const ROOM_MODES = [
  GameModeCode.DRIFT_DUEL,
  GameModeCode.ELIMINATION,
  GameModeCode.DRIFT_CLUB,
] as const;
export type RoomMode = (typeof ROOM_MODES)[number];

/** ROOM-01 tabs (Room System #13): one mode, or `all` (every live mode in one list). */
export const ROOM_LIST_ALL = 'all';
export const ROOM_LIST_MODES = [ROOM_LIST_ALL, ...ROOM_MODES] as const;
export type RoomListMode = (typeof ROOM_LIST_MODES)[number];

export const ROOM_VISIBILITIES = ['public', 'private'] as const;
export type RoomVisibility = (typeof ROOM_VISIBILITIES)[number];

/**
 * `waiting` = the room lobby (ROOM-06); `starting` = the 5 s countdown after
 * Start (R22, ROOM-06d); `live` = a match is running (Drift Club: the room
 * itself); `closed` = gone, its Room ID free again (R7).
 */
export const ROOM_STATES = ['waiting', 'starting', 'live', 'closed'] as const;
export type RoomState = (typeof ROOM_STATES)[number];

export const ROOM_CLOSE_REASONS = [
  /** Timed mode: 5 min with 0 players (R25). */
  'empty',
  /** Drift Club: the last player left (R25). */
  'last_left',
  /** Lobby Config switched the mode's Custom Rooms off (LC-R6, R32). */
  'mode_off',
  /** Drift Club #63: the room time ran out (ROOM-01c). */
  'time_ended',
] as const;
export type RoomCloseReason = (typeof ROOM_CLOSE_REASONS)[number];

export const INVITE_STATES = [
  'invited',
  'accepted',
  'declined',
  'expired',
] as const;
export type InviteState = (typeof INVITE_STATES)[number];

export const ROOM_ERRORS = {
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  /** R11: one active hosted room; a Captain is in one room at a time. */
  ALREADY_IN_ROOM: 'ALREADY_IN_ROOM',
  ROOM_FULL: 'ROOM_FULL',
  /** R26: no late join after Start in timed modes. */
  ROOM_STARTED: 'ROOM_STARTED',
  /** Drift Club #61 / R26: no join, invite or friend Join in the last 5 min. */
  ROOM_ENDING: 'ROOM_ENDING',
  /** Drift Club #62: no Host start in the last 3 min (HUD-15b ROOM ENDS SOON). */
  ROOM_ENDS_SOON: 'ROOM_ENDS_SOON',
  PASSWORD_REQUIRED: 'PASSWORD_REQUIRED',
  WRONG_PASSWORD: 'WRONG_PASSWORD',
  /** R18: 5 wrong passwords → 60 s. */
  PASSWORD_COOLDOWN: 'PASSWORD_COOLDOWN',
  /** R23: the Host cannot step out and come back to the same room. */
  HOST_LEFT: 'HOST_LEFT',
  /** Removed by the Host: no way back into that room (user 2026-10-29). */
  KICKED: 'KICKED',
  NOT_HOST: 'NOT_HOST',
  NOT_MEMBER: 'NOT_MEMBER',
  /** R22: timed modes need every slot filled. */
  ROOM_NOT_FULL: 'ROOM_NOT_FULL',
  /** R10: remove only before the start. */
  KICK_NOT_ALLOWED: 'KICK_NOT_ALLOWED',
  /** Friend R31 / Room R33: friend join is for public rooms only. */
  ROOM_PRIVATE: 'ROOM_PRIVATE',
  NOT_FRIEND: 'NOT_FRIEND',
  /** Friend R30: invite friends or Recent Players only. */
  INVITE_NOT_ALLOWED: 'INVITE_NOT_ALLOWED',
  INVITEE_OFFLINE: 'INVITEE_OFFLINE',
  INVITEE_BUSY: 'INVITEE_BUSY',
  INVITE_PENDING: 'INVITE_PENDING',
  INVITE_NOT_FOUND: 'INVITE_NOT_FOUND',
  /** R21: 2 min, or the room filled, or the Host pressed Start. */
  INVITE_EXPIRED: 'INVITE_EXPIRED',
  ROOM_STATE: 'ROOM_STATE',
  CHALLENGE_COOLDOWN: 'CHALLENGE_COOLDOWN',
  NO_ROOM_ID: 'NO_ROOM_ID',
  ROOM_BUSY: 'ROOM_BUSY',
  PLAYER_NOT_FOUND: 'PLAYER_NOT_FOUND',
  /** Replay #10: 5 spectators per room (SOC-19b). */
  SPECTATORS_FULL: 'SPECTATORS_FULL',
  /** Replay #6: Drift Club rooms cannot be spectated. */
  ROOM_NOT_SPECTATABLE: 'ROOM_NOT_SPECTATABLE',
  /** Replay #6: only a running match can be watched. */
  ROOM_NOT_LIVE: 'ROOM_NOT_LIVE',
  /** Replay #8: a player of the room is not also its spectator. */
  ALREADY_PLAYER: 'ALREADY_PLAYER',
} as const;

/** ROOM-01 row (R12): Room ID · Mode · players · Host; private rooms lock Join. */
export interface RoomListRow {
  room_id: string;
  mode: RoomMode;
  visibility: RoomVisibility;
  players: number;
  capacity: number;
  host: { player_id: string; username: string };
  /** Drift Club rooms keep their list row while live (R26 late join). */
  state: RoomState;
  created_at: string;
  /** Drift Club after Start: room end, ms (ROOM-01b TIME LEFT); null otherwise. */
  ends_at: number | null;
}

export interface RoomListView {
  /** The requested tab; on `all` each row carries its own mode. */
  mode: RoomListMode;
  rooms: RoomListRow[];
  /** The Captain's own active room (create/join refuse while it exists). */
  my_room_id: string | null;
  /** Client refresh cadence while the list is open (R15: 5–10 s). */
  refresh_s: number;
  server_time: number;
}

export type RoomPlayer = FriendCard & {
  host: boolean;
  me: boolean;
  /** ISO-8601; the longest-joined player gets the Host role (R23). */
  joined_at: string;
};

export interface RoomInviteRow {
  invite_id: string;
  player_id: string;
  state: InviteState;
  /** ISO-8601; 2 min after sending (R21). */
  expires_at: string;
}

export interface ClubChallengeView {
  /** CH-01 / CH-02 (DC Challenges sheet). */
  challenge_id: string;
  /**
   * The 10 s LIVE CHALLENGE invite opens (Drift Club #16): the Host's Start
   * + 2 s delivery lead (CLUB_INVITE_LEAD_MS); = started_at − 10 s.
   */
  invite_at: number;
  started_at: number;
  ends_at: number;
  /** Host may start the next one from here (Drift Club R16: 60 s cooldown). */
  next_at: number;
}

/** ROOM-06 lobby (and the in-match room record). */
export interface RoomView {
  room_id: string;
  mode: RoomMode;
  visibility: RoomVisibility;
  capacity: number;
  state: RoomState;
  host_player_id: string;
  is_host: boolean;
  players: RoomPlayer[];
  /** Players needed for Start: capacity in timed modes, 1 in Drift Club (R22). */
  start_needs: number;
  /** True when the viewer is the Host and the room may start now. */
  can_start: boolean;
  /** Countdown end (ms epoch) once Start was pressed (R22: 5 s). */
  starts_at: number | null;
  /** Photon session for the match tickets (`room_kind: custom`). */
  fusion_session: string | null;
  match_id: string | null;
  /** Host only: the private room password (ROOM-06 after a host pass). */
  password: string | null;
  /** Host only: invite states for the ROOM-07 panel. */
  invites: RoomInviteRow[];
  /**
   * Replay #10 / ROOM-06 row: spectator slots (separate from players);
   * `me` = the viewer is a spectator (HUD-24: no ticket, voice muted).
   */
  spectators: { count: number; cap: number; me: boolean };
  club: {
    challenge: ClubChallengeView | null;
    /** Room length, s (ROOM-06i ROOM TIME chip, ROOM-02c note; Drift Club #59). */
    room_s: number;
    /** Room end, ms, once started (ROOM ENDS IN chip); null in the lobby. */
    ends_at: number | null;
  } | null;
  closed_reason: RoomCloseReason | null;
  /** Admin message when Lobby Config closed the room (LC-R6). */
  message: string | null;
  rev: number;
  /** ms; stamped right before the answer (client clock skew). */
  server_time: number;
}

/** `custom-room:update` nudge to a room's players; they re-read the room. */
export interface RoomUpdateEvent {
  room_id: string;
  rev: number;
  /** What changed: joined, start, live, lobby, left, kicked, host, club_challenge, … */
  event: string;
  /** User id of the player who caused it, if any. */
  actor: string | null;
  /**
   * `club_challenge` only: the new `club.challenge` (same shape as the room
   * view), so members show the invite card before their re-read lands.
   */
  challenge?: ClubChallengeView;
}

/**
 * A friend's room row (SOC-09, Mini-Card): `join` = waiting in a public room
 * (Friend R31 / Room R33; Drift Club: open public room); `spectate` = in a
 * running Custom Room match (Replay #6–7, SOC-19).
 */
export interface FriendRoomRow {
  player_id: string;
  action: 'join' | 'spectate';
  /** Replay #10: watchers now / cap (SOC-19b full when count = cap). */
  spectators: { count: number; cap: number };
  room_id: string;
  mode: RoomMode;
  players: number;
  capacity: number;
  state: RoomState;
  /** Drift Club after Start: room end, ms (friend Join shows time left). */
  ends_at: number | null;
}

/** `room:invite:received` body (shape of the legacy event + G05 fields). */
export interface RoomInviteEvent {
  invite: {
    id: string;
    room_id: string;
    room_code: string;
    mode: RoomMode;
    mode_type: number;
    max_players: number;
    players: number;
    has_password: boolean;
    expires_at: string;
    /** Drift Club after Start: room end, ms (ROOM-05c time left); else null. */
    room_ends_at: number | null;
    sender: FriendCard;
    /** ms at send: the invitee's clock skew for the 2 min timer (no room read yet). */
    server_time: number;
  };
}
