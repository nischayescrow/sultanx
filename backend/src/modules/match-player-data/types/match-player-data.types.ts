import { Types } from 'mongoose';
import { RoomType } from '../schemas/match-players-data.schema';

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
  nitroUsage: number;
  crashes: number;
}
