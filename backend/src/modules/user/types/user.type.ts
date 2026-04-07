import { UserAccStatus, UserLiveStatus } from '../schemas/user.schema';

export interface findByIdResType {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  password?: string;
  email_verified?: boolean;
  picture?: string;
  avatar_id?: number;
  totalCoins?: number;
  totalXp?: number;
  totalDriftScore?: number;
  acc_status?: UserAccStatus;
  live_status?: UserLiveStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export enum UserOnlineStatus {
  OFFLINE = 0,
  ONLINE = 1,
  IN_GAME = 2,
  IN_PRIVATE_ROOM = 3,
}
