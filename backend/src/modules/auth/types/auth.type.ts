import { UserDoc } from '@/modules/user/types/user.type';

export interface LoginUserRes {
  message: string;
  data: UserDoc;
  access_token: string;
  refresh_token: string;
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

export interface SessionHash {
  session_id: string;
  user_id: string;
  socket_id?: string;
  socketStatus?: string;
  hashedToken: string;
  status: number;
  createdAt: Date;
  expiresAt: Date;
  lastSeen?: Date | number;
}

export interface verifySessionRes {
  session: SessionHash;
  user: UserDoc;
}

export interface NewSessionResType {
  session_id: string;
  access_token: string;
  refresh_token: string;
}

export const REFRESH_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
