import { Types } from 'mongoose';
import {
  DeleteAccReq,
  DeleteAccReqStatus,
} from '../schemas/delete-acc-req.schema';

export interface DeleteAccReqDoc {
  id: string;
  userId: string;
  userName: string;
  status: DeleteAccReqStatus;
  requestedAt: Date;
  deleteAt: Date;
  deletedAt?: Date | null;
  cancelledAt?: Date | null;
}

export type DeleteAccReqFullDoc = DeleteAccReqDoc;

export interface DeleteAccReqFindAllResType {
  data: DeleteAccReqDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface DeleteAccReqFindByUserIdResType {
  data: DeleteAccReqFullDoc[];
}

export type DeleteAccReqPayload = Pick<
  DeleteAccReq,
  'status' | 'requestedAt' | 'deleteAt' | 'deletedAt' | 'cancelledAt'
> & {
  userId: Types.ObjectId;
  /** Set by the admin "Delete account" action (see the schema). */
  boardUnhide?: boolean | null;
};
