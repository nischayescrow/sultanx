import {
  PlayerRankNo,
  User,
  UserAccStatus,
  UserLiveStatus,
} from '../schemas/user.schema';
import { MongoEntity } from '@/types/common.type';
import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import type { GameModeCode } from '@/modules/gamemode/types/game-mode-code';

export interface UserDocType {
  id: string;
  first_name: string;
  last_name: string;
  picture: string | null;
  totalCoins: number;
  totalTickets: number;
  totalRc: number;
  totalRg: number;
  totalXp: number;
  totalDriftScore: number;
  rank_text: string;
  rank_id: PlayerRankNo;
  level: number;
  level_target: number;
  currentBase_XP: number;
  xpFillImage_Percentage: number;
  /** Level 50 reached (M08): LXP stops, the bar is full, 'Max level'. */
  is_max_level?: boolean;
  acc_status?: UserAccStatus;
  live_status: UserLiveStatus;
  tutorial_progress: number;
  providers?: AuthType[];
  /** Finished matches, any mode, once per matchId (server-counted). */
  completedMatches?: number;
  /** True once any non-guest provider (Google/Apple) is linked. Purchase gate. */
  accountLinked?: boolean;
  /** Show APP-11 now: guest, ≥ 10 completed matches, not yet dismissed. */
  showLinkPrompt?: boolean;
  /** Lobby mode card (LC-R25–R28); Drift Duel when unset or switched off. */
  selected_mode?: GameModeCode;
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
  rank_text: string;
  rank_id: PlayerRankNo;
  level: number;
  picture: string | null;
  avatar_id: number;
  live_status: UserLiveStatus;
  /**
   * BF10: the UI 2 identity ids, -1 = none (0 is a real item: photo 0, PFR-001). The legacy fields above keep 0 for
   * "none" because the legacy UI indexes its art lists with them.
   */
  photo_id?: number;
  photo_frame_id?: number;
  name_frame_id?: number;
}

/** Snapshot fields that can appear in friend:presence:changed.friend patches. */
export type FriendProfileField = keyof Omit<UserWithEqpInvDocType, 'id'>;

export type FriendProfilePatch = Pick<UserWithEqpInvDocType, 'id'> &
  Partial<Omit<UserWithEqpInvDocType, 'id'>>;

export type FindByIdFullUserType = MongoEntity<User> & {
  rankText: string;
};
