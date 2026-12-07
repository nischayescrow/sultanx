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
  fid: string | null;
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
  totalRc: number;
  totalRg: number;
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
  totalRc: number;
  totalRg: number;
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
    | 'fid'
    | 'playerId'
    | 'firstName'
    | 'lastName'
    | 'picture'
    | 'liveStatus'
    | 'accStatus'
    | 'bannedAt'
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
  >
>;

export type PushRecipient = {
  id: string;
  playerId: string;
  fid: string;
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
  ranks?: number[];
  levelMin?: number | null;
  levelMax?: number | null;
  inactiveBefore?: Date | null;
  platform?: number | null;
  language?: string | null;
  tutorialIncomplete?: boolean;
  notInCrew?: boolean;
  createdSince?: Date | null;
  activityWindows?: { start: Date; end: Date }[];
};
