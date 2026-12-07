import { Types } from 'mongoose';
import { MatchHistory, MatchStatus } from '../schemas/match-history.schema';

export interface MatchHistoryDoc {
  id: string;
  roomId: string;
  gameMode: string;
  status: MatchStatus;
  startedAt: Date;
  endedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchHistoryFullDoc = MatchHistoryDoc;

export interface MatchHistoryFindAllResType {
  data: MatchHistoryDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface MatchHistoryPayload {
  roomId: string;
  gameMode: string;
  status?: MatchStatus;
  startedAt: Date;
  endedAt?: Date;
}

export type MatchHistoryUpdatePayload = Partial<{
  roomId: string;
  gameMode: Types.ObjectId;
  status: MatchStatus;
  startedAt: Date;
  endedAt: Date | null;
}>;
