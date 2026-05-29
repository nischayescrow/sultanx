import {
  PlayerRank,
  UserAccStatus,
  UserLiveStatus,
} from '../schemas/user.schema';
import { PlayerRankArr } from '../schemas/user.schema';

export interface UserDocType {
  id: string;
  first_name: string;
  last_name: string;
  auth_id?: string;
  auth_id_verified?: boolean;
  password?: string;
  picture: string;
  avatar_id: number;
  totalCoins: number;
  totalTickets: number;
  totalXp: number;
  totalDriftScore: number;
  rank_text: string;
  rank_id: PlayerRank;
  level: number;
  level_target?: number;
  currentBase_XP?: number;
  xpFillImage_Percentage?: number;
  acc_status?: UserAccStatus;
  live_status: UserLiveStatus;
  tutorial_progress: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface SearchUserDocType {
  id: string;
  first_name: string;
  picture?: string;
  avatar_id?: number;
  live_status?: UserLiveStatus;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  level: number;
  rank_text: string;
  rank_id: PlayerRank;
}
