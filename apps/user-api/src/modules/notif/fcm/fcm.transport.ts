import { NotifCategory } from '../types/notif.types';

/** Nest token for the FCM transport (swapped for a mock in specs/e2e). */
export const FCM_TRANSPORT = Symbol('FCM_TRANSPORT');

/** Max messages per `sendEach` call (firebase-admin limit, Architecture). */
export const FCM_BATCH_SIZE = 500;

export interface FcmMessage {
  /** The device's FCM registration id: its Firebase Installation ID (FID). */
  token: string;
  title: string;
  body: string;
  /** Android channel id = category (Architecture "Android channels"). */
  category: NotifCategory;
  imageUrl: string | null;
  /** Strings only; ids + display strings (Compliance: no sensitive data). */
  data: Record<string, string>;
  /** Collapses a re-send of the same message on the device. */
  collapseKey: string;
}

export interface FcmResult {
  success: boolean;
  messageId?: string;
  /** firebase-admin error code, e.g. `messaging/registration-token-not-registered`. */
  errorCode?: string;
}

export interface FcmTransport {
  /** `true` when real pushes leave the server. */
  readonly live: boolean;
  /** One result per message, same order (firebase-admin `sendEach`). */
  sendEach(messages: FcmMessage[]): Promise<FcmResult[]>;
}

/** The token is dead: delete it (Architecture "Token service"). */
export const DEAD_TOKEN_CODES: ReadonlySet<string> = new Set([
  'messaging/registration-token-not-registered',
  'messaging/installation-id-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-recipient',
]);
// `messaging/mismatched-credential` is not here: it also comes back for every
// token when the server's Firebase credentials point at the wrong project, and
// pruning on it would delete every device. It stays in the send log's codes.

/** Transient (5xx / throttled): retry with jitter, dead-letter after 3. */
export const TRANSIENT_CODES: ReadonlySet<string> = new Set([
  'messaging/internal-error',
  'messaging/server-unavailable',
  'messaging/unknown-error',
  'messaging/message-rate-exceeded',
  'messaging/device-message-rate-exceeded',
  'messaging/quota-exceeded',
  'app/network-error',
  'app/network-timeout',
]);
