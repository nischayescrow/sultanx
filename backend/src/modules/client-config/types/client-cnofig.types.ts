import { Types } from 'mongoose';
import { UnderMaintenance } from '../schemas/client-config.schema';

export interface ClientConfigDataType {
  id: string;
  clientBuildVersion: number;
  updateRequired: number;
  underMaintenance: UnderMaintenance;
}

export interface ClientConfigResType {
  _id: Types.ObjectId;
  clientBuildVersion: number;
  updateRequired: number;
  underMaintenance: {
    currentStatus: boolean;
    message: string;
    upcomingStatus: boolean;
  };
}
