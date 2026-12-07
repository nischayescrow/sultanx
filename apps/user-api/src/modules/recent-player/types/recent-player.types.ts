import {
  PlayerRankNo,
  UserLiveStatus,
} from '@/modules/user/schemas/user.schema';

export interface RecentPlayerResType {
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
}
