import {
  RecentActivityType,
  RecentPlayerDocument,
} from '../schemas/recent-player.schema';

export interface RecentPlayersDataType {
  id: string;
  user_id: string;
  recent_player_id: string;
  recent_activity: RecentActivityType;
  meta_data: any;
  createdAt?: Date;
}

export type RecentPlayerDocType = Omit<RecentPlayerDocument, 'id'>;
