import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { SocketStatus } from '@/modules/socket/enums/socket.enum';
import {
  FindByIdFullUserType,
  UserDocType,
} from '@/modules/user/types/user.type';

export interface LoginUserRes {
  message: string;
  data: UserDocType;
  access_token: string;
  refresh_token: string;
  /** Guest login only, returned once when a guest secret is issued. */
  guest_id?: string;
  guest_secret?: string;
}

export interface RefreshTokenRes {
  access_token: string;
  refresh_token: string;
}

export interface TokenPayloadType {
  user_id: string;
  session_id: string;
  /** Unique id so refresh JWTs differ even when signed in the same second. */
  jti?: string;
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
  socketStatus?: SocketStatus;
  hashedToken: string;
  status: number;
  createdAt: Date;
  /** Written as a Date; read back from the Redis hash as a string. */
  expiresAt: Date | string;
  lastSeen?: Date;
  lang?: Language | string;
  /** BF49 (TC-219): the refresh token before the last rotation, and when it rotated (epoch ms). */
  prevHashedToken?: string;
  rotatedAt?: number | string;
}

export interface verifySessionRes {
  session: string;
  user: string;
}

export interface NewSessionResType {
  session_id: string;
  access_token: string;
  refresh_token: string;
}

/** Provider data the server keeps: name and provider user id, never email (Authentication #16). */
export interface GoogleUserData {
  sub: string;
  picture?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
}

export interface AppleUserData {
  sub: string;
}
