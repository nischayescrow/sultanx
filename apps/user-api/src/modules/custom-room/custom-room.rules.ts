import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import type { LobbyConfig } from '@/modules/config/keys/lobby.schema';
import type { RoomMode } from './types/custom-room.types';

/**
 * Custom Room rules (Room System R7–R26, Friend R30/R31, Replay R10), pure.
 * Engineering placeholders (not GDD rules) are marked as such.
 */

/** R7: 4-digit Room ID. */
export const ROOM_ID_MIN = 1000;
export const ROOM_ID_MAX = 9999;
/** Tries before `NO_ROOM_ID` (placeholder). */
export const ROOM_ID_ATTEMPTS = 20;

/** R8: private password length. */
export const PASSWORD_MIN = 4;
export const PASSWORD_MAX = 8;
/** R18: 5 wrong passwords per player per room, then 60 s. */
export const PASSWORD_TRIES = 5;
export const PASSWORD_COOLDOWN_MS = 60_000;
/** Placeholder: how long a player's wrong tries in a room are remembered. */
export const PASSWORD_TRIES_WINDOW_MS = 24 * 60 * 60_000;

/** R21: an invite lasts 2 minutes. */
export const INVITE_TTL_MS = 2 * 60_000;
/** R22: 5 s countdown after Start. */
export const COUNTDOWN_MS = 5_000;
/** R25: an empty timed room closes after 5 minutes. */
export const EMPTY_CLOSE_MS = 5 * 60_000;
/** R15: the list refreshes every 5–10 s while open. */
export const LIST_REFRESH_S = 5;
/** Replay R10: up to 5 spectators, apart from player slots (G08). */
export const SPECTATOR_CAP = 5;
/**
 * Placeholder: a spectator who has not read the room (GET every 10 s while
 * watching) for this long is treated as gone and frees the slot.
 */
export const SPECTATOR_SILENT_MS = 60_000;
/** Drift Club R16: 60 s cooldown between host-started challenges. */
export const CHALLENGE_COOLDOWN_MS = 60_000;
/** ROOM-01 rows (placeholder). */
export const LIST_LIMIT = 50;

/**
 * Placeholder: a lobby Captain who has not polled (GET every 5 s) for this
 * long is treated as gone (app killed, no Leave) so the slot frees up.
 */
export const MEMBER_SILENT_MS = 30_000;
/**
 * Placeholder: after a match ends the Captains get this long (post-match
 * screens) to come back to the lobby before the silent rule applies.
 */
export const AFTER_MATCH_GRACE_MS = 120_000;
/**
 * Placeholder: a Start whose match never got a ticket (nobody loaded the
 * race) returns the room to the lobby after the match start window.
 */
export const START_LINK_MS = 5 * 60_000;

export function isTimed(mode: RoomMode): boolean {
  return mode !== GameModeCode.DRIFT_CLUB;
}

/** R9: Duel 2, Elimination 5; Drift Club from Lobby Config (default 8). */
export function capacityOf(mode: RoomMode, lobby: LobbyConfig): number {
  switch (mode) {
    case GameModeCode.DRIFT_DUEL:
      return 2;
    case GameModeCode.ELIMINATION:
      return 5;
    default:
      return lobby.club.room_size;
  }
}

/** R22: timed modes start full; Drift Club with 1 player. */
export function startNeeds(mode: RoomMode, capacity: number): number {
  return isTimed(mode) ? capacity : 1;
}

/** Legacy `mode_type` of the room invite event (FusionManager: 0 Duel, 1 Elimination, 5 Club). */
export function legacyModeType(mode: RoomMode): number {
  switch (mode) {
    case GameModeCode.DRIFT_DUEL:
      return 0;
    case GameModeCode.ELIMINATION:
      return 1;
    default:
      return 5;
  }
}

export function randomRoomCode(rand: () => number = Math.random): string {
  const span = ROOM_ID_MAX - ROOM_ID_MIN + 1;
  return String(ROOM_ID_MIN + Math.floor(rand() * span));
}

/** R8: 4–8 characters, no surrounding spaces. */
export function passwordValid(pw: unknown): pw is string {
  return (
    typeof pw === 'string' &&
    pw.length >= PASSWORD_MIN &&
    pw.length <= PASSWORD_MAX &&
    pw.trim() === pw
  );
}

/** R14: most open slots first, then newest. */
export function compareListRows(
  a: { open: number; createdAt: number },
  b: { open: number; createdAt: number },
): number {
  return b.open - a.open || b.createdAt - a.createdAt;
}

/** R23/R24: the Host role passes to the longest-joined player. */
export function nextHost<T extends { userId: unknown; joinedAt: Date }>(
  members: T[],
): T | null {
  if (members.length === 0) return null;
  return [...members].sort(
    (a, b) => a.joinedAt.getTime() - b.joinedAt.getTime(),
  )[0];
}

/** R18: tries left after `count` wrong passwords. */
export function triesLeft(count: number): number {
  return Math.max(0, PASSWORD_TRIES - count);
}

/** Replay #6 (GDD 2026-11-05): Custom Room Drift Duel and Elimination matches only; Drift Club rooms never. */
export function spectatableMode(mode: RoomMode): boolean {
  return mode === GameModeCode.DRIFT_DUEL || mode === GameModeCode.ELIMINATION;
}

/**
 * Replay #6 / #8 / #21: a Duel or Elimination room can be watched from the
 * host's Start (the countdown) through the race; never a Drift Club room.
 */
export function spectatable(mode: RoomMode, state: string): boolean {
  return spectatableMode(mode) && (state === 'starting' || state === 'live');
}
