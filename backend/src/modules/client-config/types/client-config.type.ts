import { LocalizedTextType } from '../../localization/types/localized.type';
import { UpdateRequired } from '../schemas/client-config.schema';

export interface UnderMaintenancePayload {
  currentStatus: boolean;
  upcomingStatus: boolean;
  message: LocalizedTextType;
}

export interface ClientConfigPayload {
  clientBuildVersion: number;
  updateRequired: UpdateRequired;
  underMaintenance: UnderMaintenancePayload;
}

export interface ClientConfigFullDoc {
  id: string;
  clientBuildVersion: number;
  updateRequired: number;
  underMaintenance: UnderMaintenancePayload;
  createdAt: Date;
  updatedAt: Date;
}

export interface ClientConfigDoc
  extends Omit<ClientConfigFullDoc, 'underMaintenance'> {
  underMaintenance: {
    currentStatus: boolean;
    upcomingStatus: boolean;
    message: string;
  };
}

export interface ClientConfigFindAllResType {
  data: ClientConfigDoc[];
  total: number;
  page: number;
  limit: number;
}
