/**
 * Authentication #26 (one active session per account). Extra `code` on the 401
 * of a token whose session was ended by a sign-in on another device, on the
 * REST guard, `/auth/refresh` and the socket handshake. Status and message stay
 * as they were, so older clients keep working. Expired, signed-out, blocked and
 * deleted accounts never get it.
 */
export const SESSION_REPLACED = 'SESSION_REPLACED';

/** Sent to the replaced session's own sockets at the new sign-in, just before they are disconnected. */
export const SESSION_REPLACED_EVENT = 'session:replaced';

export type SessionReplacedPayload = {
  status: 401;
  code: typeof SESSION_REPLACED;
  /** The session that ended (the `session_id` claim of that device's own tokens). */
  session_id: string;
};
