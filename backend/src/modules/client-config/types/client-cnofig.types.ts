import { Types } from 'mongoose';
import { UnderMaintenance } from '../schemas/client-config.schema';

export interface ClientConfigDataType {
  id: string;
  clientBuildVersion: number;
  updateRequired: boolean;
  underMaintenance: UnderMaintenance;
}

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
