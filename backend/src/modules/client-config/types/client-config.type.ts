import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { UnderMaintenance } from '../schemas/client-config.schema';

export interface ClientConfigDataType {
  id: string;
  clientBuildVersion: number;
  updateRequired: number;
  underMaintenance: UnderMaintenance;
}

export interface ClientConfigPayloadType {
  clientBuildVersion: number;
  updateRequired: number;
  underMaintenance: {
    currentStatus: boolean;
    upcomingStatus: boolean;
    message: LocalizedTextType;
  };
}

export interface ClientConfigResType {
  id: string;
  clientBuildVersion: number;
  updateRequired: number;
  underMaintenance: {
    currentStatus: boolean;
    upcomingStatus: boolean;
    message: string;
  };
}
