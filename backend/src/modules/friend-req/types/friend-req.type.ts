import { FriendReqStatus } from '../schemas/friend-req.schema';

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
