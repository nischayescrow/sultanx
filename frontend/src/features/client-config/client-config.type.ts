import type { LocalizedTextType } from "../../types/common.type";

export interface ClientConfigDoc {
  id: string;
  clientBuildVersion: number;
  updateRequired: boolean;
  underMaintenance: {
    currentStatus: boolean;
    upcomingStatus: boolean;
    message: string;
  };
  createdAt: string;
  updatedAt?: string;
}

export interface ClientConfigFullDoc {
  id: string;
  clientBuildVersion: number;
  updateRequired: boolean;
  underMaintenance: {
    currentStatus: boolean;
    upcomingStatus: boolean;
    message: LocalizedTextType;
  };
  createdAt: string;
  updatedAt?: string;
}
