import type { LocalizedTextType } from "../../types/common.type";

export interface ClientConfigDoc {
  id: string;
  clientBuildVersion: number;
  updateRequired: number;
  underMaintenance: {
    currentStatus: boolean;
    upcomingStatus: boolean;
    message: LocalizedTextType;
  };
  createdAt: string;
  updatedAt?: string;
}
