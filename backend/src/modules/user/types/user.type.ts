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
  avatarId: number;
  liveStatus: UserLiveStatus;
  accStatus: UserAccStatus;
  role?: UserRole;
  primaryPlatform: DevicePlatform | null;
  totalCoins: number;
  totalTickets: number;
  totalRc: number;
  totalRg: number;
  totalXp: number;
  totalDriftScore: number;
  rank: PlayerRankNo;
  rankText: string;
  level: number;
  levelTarget: number;
  tutorialProgress: number;
  battlePassXp: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserDoc {
  id: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  picture: string | null;
  avatarId: number;
  liveStatus: UserLiveStatus;
  accStatus: UserAccStatus;
  role?: UserRole;
  primaryPlatform: DevicePlatform | null;
  totalCoins: number;
  totalTickets: number;
  totalRc: number;
  totalRg: number;
  totalXp: number;
  totalDriftScore: number;
  rank: PlayerRankNo;
  rankText: string;
  level: number;
  tutorialProgress: number;
  battlePassXp: number;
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
    | 'avatarId'
    | 'liveStatus'
    | 'accStatus'
    | 'role'
    | 'primaryPlatform'
    | 'totalCoins'
    | 'totalTickets'
    | 'totalRc'
    | 'totalRg'
    | 'totalXp'
    | 'totalDriftScore'
    | 'rank'
    | 'level'
    | 'levelTarget'
    | 'tutorialProgress'
    | 'battlePassXp'
  >
>;
