import { Types } from 'mongoose';

export interface ClientConfigResType {
  _id: Types.ObjectId;
  clientBuildVersion: number;
  updateRequired: boolean;
  underMaintenance: {
    currentStatus: boolean;
    message: string;
    upcomingStatus: boolean;
  };
}
