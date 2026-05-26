import {
  AuthType,
  PlayerRank,
  UserAccStatus,
  UserLiveStatus,
} from '../schemas/user.schema';

export interface UserDocType {
  id: string;
  first_name: string;
  last_name: string;
  auth_type?: AuthType;
  auth_id: string;
  auth_id_verified?: boolean;
  password?: string;
  picture?: string;
  avatar_id?: number;
  totalCoins?: number;
  totalTickets?: number;
  totalXp?: number;
  totalDriftScore?: number;
  rank?: PlayerRank;
  level?: number;
  acc_status?: UserAccStatus;
  live_status?: UserLiveStatus;
  tutorial_progress?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface SearchUserDocType {
  id: string;
  first_name: string;
  last_name: string;
  auth_type?: AuthType;
  auth_id: string;
  auth_id_verified: boolean;
  picture: string;
  avatar_id: number;
  acc_status: UserAccStatus;
  live_status: UserLiveStatus;
}
