import { EquippedBadgesResType } from '@/modules/player-inventory/types/player-inventory.type';
import {
  RecentActivityType,
  RecentPlayerDocument,
} from '../schemas/recent-player.schema';
import {
  PlayerRankName,
  UserLiveStatus,
} from '@/modules/user/schemas/user.schema';

export interface RecentPlayersDataType {
  id: string;
  user_id: string;
  recent_player_id: string;
  recent_activity: RecentActivityType;
  meta_data: any;
  createdAt?: Date;
}

export type RecentPlayerDocType = Omit<RecentPlayerDocument, 'id'>;

export interface RecentPlayerResType {
  id: string;
  first_name: string;
  last_name: string;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  equipped_title: Record<number, string>;
  equipped_badges: EquippedBadgesResType;
  rank_text: string;
  rank_id: PlayerRankName;
  level: number;
  picture: string | null;
  avatar_id: number;
  live_status: UserLiveStatus;
}
