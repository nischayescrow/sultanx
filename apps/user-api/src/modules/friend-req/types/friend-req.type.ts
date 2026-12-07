import { RecentPlayerDocument } from '@/modules/recent-player/schemas/recent-player.schema';
import {
  FriendReqDocument,
  FriendReqStatus,
} from '../schemas/friend-req.schema';

export interface GetUserSentReqRes {
  id: string;
  receiver: string;
  status: FriendReqStatus;
  createdAt: Date | undefined;
  updatedAt: Date | undefined;
}

export interface GetUserReceivedReqs {
  id: string;
  sender: string;
  status: FriendReqStatus;
  createdAt: Date | undefined;
  updatedAt: Date | undefined;
}

export interface RecentPlayerFindDoc {
  id: string;
  sender_id: string;
  receiver_id: string;
  status: FriendReqStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type FriendReqDocType = Omit<FriendReqDocument, 'id'>;

/** Socket handler ack shape returned by friend-request socket flows. */
export type FriendReqSocketResult = {
  ok: boolean;
  status?: number;
};
