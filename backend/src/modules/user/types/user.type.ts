import {
  DevicePlatform,
  PlayerRankNo,
  User,
  UserAccStatus,
  UserLiveStatus,
  UserRole,
} from '../schemas/user.schema';

export interface UserFullDoc {
  id: string;
  fcmToken: string | null;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  picture: string | null;
  liveStatus: UserLiveStatus;
  accStatus: UserAccStatus;
  role?: UserRole;
  primaryPlatform: DevicePlatform | null;
  totalCoins: number;
  totalTickets: number;
  totalXp: number;
  totalDriftScore: number;
  rank: PlayerRankNo;
  rankText: string;
  level: number;
  levelTarget: number;
  tutorialProgress: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserDoc {
  id: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  picture: string | null;
  liveStatus: UserLiveStatus;
  accStatus: UserAccStatus;
  role?: UserRole;
  primaryPlatform: DevicePlatform | null;
  totalCoins: number;
  totalTickets: number;
  totalXp: number;
  totalDriftScore: number;
  rank: PlayerRankNo;
  rankText: string;
  level: number;
  tutorialProgress: number;
  createdAt: Date;
}

export interface UserFindAllResType {
  data: UserDoc[];
  total: number;
  page: number;
  limit: number;
}

export type UserPayload = Partial<
  Pick<
    User,
    | 'fcmToken'
    | 'playerId'
    | 'firstName'
    | 'lastName'
    | 'picture'
    | 'liveStatus'
    | 'accStatus'
    | 'role'
    | 'primaryPlatform'
    | 'totalCoins'
    | 'totalTickets'
    | 'totalXp'
    | 'totalDriftScore'
    | 'rank'
    | 'level'
    | 'levelTarget'
    | 'tutorialProgress'
  >
>;

export type PushRecipient = {
  id: string;
  playerId: string;
  fcmToken: string;
};

export type UserBrief = {
  id: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  accStatus: UserAccStatus;
  hasToken: boolean;
};

export type PushCountFilter = {
  userIds?: string[];
  activeOnly: boolean;
  withToken: boolean;
  excludeAdmins: boolean;
  afterId?: string | null;
};
