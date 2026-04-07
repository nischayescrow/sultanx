import { Types } from 'mongoose';
import { UserAccStatus, UserLiveStatus } from '../schemas/user.schema';
import { FriendReqStatus } from 'src/modules/friend-req/schemas/friend-req.schema';

export interface UserProj {
  _id: 0 | 1;
  first_name: 0 | 1;
  last_name: 0 | 1;
  email: 0 | 1;
  password?: 0 | 1;
  email_verified?: 0 | 1;
  picture?: 0 | 1;
  avatar_id?: 0 | 1;
  acc_status?: 0 | 1;
  live_status?: 0 | 1;
  createdAt?: 0 | 1;
  updatedAt?: 0 | 1;
}

export interface FriendReqType {
  id: string;
  sender?: findByIdResType;
  receiver?: findByIdResType;
  status: FriendReqStatus;
  createdAt?: Date;
  updatedAt?: Date;
  __v?: number | string;
}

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

export interface FrinedsListType {
  friend_id: string;
  first_name: string;
  last_name: string;
  email: string;
  picture: string;
  avatar_id?: number;
  liveStatus: UserOnlineStatus;
}
