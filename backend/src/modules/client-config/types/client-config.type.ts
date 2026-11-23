import { LocalizedTextType } from '../../localization/types/localized.type';

export interface UnderMaintenancePayload {
  currentStatus: boolean;
  upcomingStatus: boolean;
  message: LocalizedTextType;
}

export interface ClientConfigPayload {
  clientBuildVersion: number;
  updateRequired: boolean;
  underMaintenance: UnderMaintenancePayload;
}

export interface ClientConfigFullDoc {
  id: string;
  clientBuildVersion: number;
  updateRequired: boolean;
  underMaintenance: UnderMaintenancePayload;
  createdAt: Date;
  updatedAt: Date;
}

export interface ClientConfigDoc extends Omit<
  ClientConfigFullDoc,
  'underMaintenance'
> {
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
