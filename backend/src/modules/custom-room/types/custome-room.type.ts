import { MatchStatus } from '@/modules/match-history/schemas/match-history.schema';
import {
  DoNotFinishReason,
  RoomType,
} from '@/modules/match-player-data/schemas/match-players-data.schema';

export interface CustomRoomDocType {
  id: string;
  room_id: string;
  room_type: RoomType;
  isPrivateRoom: boolean;
  room_status: MatchStatus;
  started_at: Date;
  ended_at: Date;
  match_id: string;
  game_mode_name: string;
  user_id: string;
  first_name: string;
  last_name: string;
  position: number;
  car_id: string;
  xp: number;
  coins: number;
  drift_score: number;
  finished: boolean;
  finish_time_ms: number;
  is_master: boolean;
  stayTop2: boolean;
  photoSnaps: boolean;
  microChlWon: number;
  dnf_reason: DoNotFinishReason;
  top_speed: number;
  nitro_usage: number;
  crashes: number;
  createdAt: Date;
}
