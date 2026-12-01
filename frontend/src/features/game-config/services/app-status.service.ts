import api from "../../../lib/api";
import type {
  LocalizedText,
  MaintenanceCategory,
  MaintenanceConfig,
  VersionPolicyConfig,
} from "../game-config.type";

/** DriftGame maintenance state (`maintenanceStateAt`). */
export type MaintenanceState = {
  phase: "none" | "scheduled" | "warning" | "active";
  kind: "scheduled" | "emergency" | null;
  id: string | null;
  start_at: string | null;
  eta: string | null;
  message: LocalizedText | null;
  /** When the advance banner starts; null = from scheduling. */
  banner_at: string | null;
};

export type AppStatus = {
  version_policy: { version: number; payload: VersionPolicyConfig };
  maintenance: { version: number; payload: MaintenanceConfig; state: MaintenanceState };
};

const BASE = "/admin/game-config";

export const fetchAppStatus = () => api.get<{ data: AppStatus }>(`${BASE}/app-status`);

export const scheduleMaintenance = (body: {
  start_at: string;
  eta: string | null;
  message: LocalizedText;
  banner_lead_s: number | null;
  reason: string;
}) => api.post(`${BASE}/maintenance/schedule`, body);

export const cancelMaintenance = (reason: string) =>
  api.delete(`${BASE}/maintenance/schedule`, { data: { reason } });

export const startEmergency = (body: {
  eta: string | null;
  message: LocalizedText;
  category: MaintenanceCategory;
  reason?: string;
}) => api.post(`${BASE}/maintenance/emergency`, body);

export const endMaintenance = (reason: string) =>
  api.post(`${BASE}/maintenance/end`, { reason });

export const updateVersionPolicy = (body: {
  msv?: number | null;
  recommended?: number | null;
  latest?: number | null;
  store_urls?: { android?: string | null; ios?: string | null };
  reason: string;
}) => api.patch(`${BASE}/version-policy`, body);

export const registerRelease = (body: {
  build: number;
  released_at?: string;
  reason: string;
}) => api.post(`${BASE}/version-policy/releases`, body);
