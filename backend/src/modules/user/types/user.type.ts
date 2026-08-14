import { EquippedBadgesResType } from '@/modules/player-inventory/types/player-inventory.type';
import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import {
  PlayerRankNo,
  User,
  UserAccStatus,
  UserLiveStatus,
} from '../schemas/user.schema';
import { MongoEntity } from '@/types/common.type';

export interface UserDocType {
  id: string;
  first_name: string;
  last_name: string;
  picture: string | null;
  avatar_id: number;
  totalCoins: number;
  totalTickets: number;
  totalXp: number;
  totalDriftScore: number;
  rank_text: string;
  rank_id: PlayerRankNo;
  level: number;
  level_target?: number;
  currentBase_XP?: number;
  xpFillImage_Percentage?: number;
  acc_status?: UserAccStatus;
  live_status: UserLiveStatus;
  tutorial_progress: number;
  providers?: AuthType[];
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
  rank_id: PlayerRankNo;
}

export interface UserWithEqpInvDocType {
  id: string;
  first_name: string;
  last_name: string;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  equipped_title: Record<number, string>;
  equipped_badges: EquippedBadgesResType;
  rank_text: string;
  rank_id: PlayerRankNo;
  level: number;
  picture: string | null;
  avatar_id: number;
  live_status: UserLiveStatus;
}

/** Snapshot fields that can appear in friend:presence:changed.friend patches. */
export type FriendProfileField = keyof Omit<UserWithEqpInvDocType, 'id'>;

export type FriendProfilePatch = Pick<UserWithEqpInvDocType, 'id'> &
  Partial<Omit<UserWithEqpInvDocType, 'id'>>;

export type FindByIdFullUserType = MongoEntity<User> & {
  rankText: string;
};
