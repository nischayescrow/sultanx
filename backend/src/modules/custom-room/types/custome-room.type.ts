import { MatchStatus } from '@/modules/match-history/schemas/match-history.schema';
import {
  DoNotFinishReason,
  RoomType,
} from '@/modules/match-player-data/schemas/match-players-data.schema';

export interface CustomRoomDocType {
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
  nitroUsage: number;
  crashes: number;
  createdAt: Date;
}
