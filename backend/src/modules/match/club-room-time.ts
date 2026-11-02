/**
 * Drift Club Room Timer (Drift Club #59–66, Room System #13/#24–26), pure.
 *
 * A room lasts the Lobby Config room length (`lobby.club.room_min`, default
 * 60): Auto rooms from creation, Custom rooms from the Host's Start. The
 * Host cannot extend it. Fixed GDD values (not admin config):
 * - last 5 min (#61): no new Captains (matchmaking, list, invites, friend
 *   Join, reconnect #65), no Car Grab starts;
 * - last 3 min (#62): no new Micro Challenge invite, no Host start;
 * - 0:00 (#63): the room closes for everyone.
 */

/** #61: the last 5 minutes take no new Captains. */
export const CLUB_LAST_JOIN_MS = 5 * 60_000;
/** #62: no challenge invite / Host start in the last 3 minutes. */
export const CLUB_LAST_CHALLENGE_MS = 3 * 60_000;
/** #15: the LIVE CHALLENGE invite rings for 10 s before the challenge starts. */
export const CLUB_INVITE_MS = 10_000;
/**
 * Engineering placeholder: an ACCEPT that left the client inside the 10 s
 * window still counts when it reaches the server up to 2 s late.
 */
export const CLUB_ACCEPT_GRACE_MS = 2_000;

export function clubRoomEndsAt(start: Date, roomMin: number): Date {
  return new Date(start.getTime() + roomMin * 60_000);
}

/** ms left in the room (never negative); null = a room without a timer (before MF9). */
export function clubTimeLeftMs(
  endsAt: Date | null | undefined,
  now: Date,
): number | null {
  if (!endsAt) return null;
  return Math.max(0, endsAt.getTime() - now.getTime());
}

/** #61 / #65: true once the room takes no new Captains (and after it ended). */
export function clubClosedToJoin(
  endsAt: Date | null | undefined,
  now: Date,
): boolean {
  const left = clubTimeLeftMs(endsAt, now);
  return left !== null && left <= CLUB_LAST_JOIN_MS;
}

/** #62: an invite (or Host start) at `at` is allowed only before the last 3 min. */
export function clubChallengeAllowed(
  endsAt: Date | null | undefined,
  at: Date,
): boolean {
  const left = clubTimeLeftMs(endsAt, at);
  return left === null || left > CLUB_LAST_CHALLENGE_MS;
}

/** #61: a Car Grab starting at `at` is allowed only before the last 5 min. */
export function clubGrabAllowed(
  endsAt: Date | null | undefined,
  at: Date,
): boolean {
  const left = clubTimeLeftMs(endsAt, at);
  return left === null || left > CLUB_LAST_JOIN_MS;
}
