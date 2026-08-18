import { Types } from 'mongoose';
import { MatchStatus } from '@/modules/match-history/schemas/match-history.schema';
import {
  DoNotFinishReason,
  RoomType,
} from '../schemas/match-players-data.schema';

export interface MatchPlayerDataFullDoc {
  id: string;
  userId: string;
  matchId: string;
  roomType?: RoomType;
  isPrivateRoom: boolean;
  isMaster: boolean;
  carId?: string | null;
  position: number;
  stayTop2: boolean;
  photoSnaps: boolean;
  microChlWon: number;
  finished: boolean;
  finishTimeSec: number;
  dnfReason: number;
  xp: number;
  coins: number;
  driftScore: number;
  topSpeed: number;
  longestDriftTime: number;
  nitroUsage: number;
  crashes: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchPlayerDataDoc = MatchPlayerDataFullDoc;

export interface MatchPlayerDataFindAllResType {
  data: MatchPlayerDataDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface MatchPlayerDataFindByUserIdResType {
  data: MatchPlayerDataDoc[];
}

export interface MatchPlayerDataPayload {
  userId: Types.ObjectId;
  matchId: Types.ObjectId;
  roomType?: RoomType;
  isPrivateRoom?: boolean;
  isMaster: boolean;
  carId?: Types.ObjectId | null;
  position: number;
  stayTop2?: boolean;
  photoSnaps?: boolean;
  microChlWon?: number;
  finished: boolean;
  finishTimeSec: number;
  dnfReason?: number;
  xp: number;
  coins: number;
  driftScore: number;
  topSpeed: number;
  longestDriftTime: number;
  nitroUsage: number;
  crashes: number;
}

/** Admin custom-room search row (joined match-player-data + match-history + user + gameMode). */
export interface CustomRoomSearchDoc {
  id: string;
  roomId: string;
  roomType: RoomType;
  isPrivateRoom: boolean;
  roomStatus: MatchStatus;
  startedAt: Date;
  endedAt: Date;
  matchId: string;
  gameModeName: string;
  userId: string;
  firstName: string;
  lastName: string;
  position: number;
  carId: string;
  xp: number;
  coins: number;
  driftScore: number;
  finished: boolean;
  finishTimeSec: number;
  isMaster: boolean;
  stayTop2: boolean;
  photoSnaps: boolean;
  microChlWon: number;
  dnfReason: DoNotFinishReason;
  topSpeed: number;
  longestDriftTime: number;
  nitroUsage: number;
  crashes: number;
  createdAt: Date;
}

export interface CustomRoomSearchResult {
  data: CustomRoomSearchDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface CustomRoomSearchParams {
  limit?: number;
  page?: number;
  text?: string;
  gameMode?: string;
  status?: MatchStatus;
  roomType?: RoomType;
  isPrivateRoom?: boolean;
  finished?: boolean;
  startDate?: Date;
  endDate?: Date;
}
