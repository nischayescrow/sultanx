import { UserDoc } from '@/modules/user/types/user.type';

export interface LoginUserRes {
  message: string;
  data: UserDoc;
  access_token: string;
  refresh_token: string;
}

/** Password accepted after an ADM-47 reset: set a new one to get a session. */
export interface LoginPasswordChangeStep {
  message: string;
  password_change: true;
  challenge: string;
}

export interface TokenPayloadType {
  user_id: string;
  session_id: string;
  isRefreshToken?: boolean;
}

export enum SessionStatus {
  BLOCKED = 0,
  ACTIVE = 1,
  LOGOUT = 2,
}

/** A refresh token that was replaced less than the reuse window ago (BF68 item 15). */
export interface PreviousRefreshToken {
  /** SHA-256 hex of the token. */
  hash: string;
  /** When it was replaced (epoch ms). */
  at: number;
}

export interface SessionHash {
  session_id: string;
  user_id: string;
  socket_id?: string;
  socketStatus?: string;
  /** SHA-256 hex of the current refresh token. */
  hashedToken: string;
  /** Tokens replaced in the last REFRESH_REUSE_GRACE_MS; each is accepted any number of times inside that window (see AuthService). */
  prevTokens: PreviousRefreshToken[];
  status: number;
  createdAt: Date;
  expiresAt: Date;
  lastSeen?: Date | number;
}

export interface NewSessionResType {
  session_id: string;
  access_token: string;
  refresh_token: string;
}

export const REFRESH_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
