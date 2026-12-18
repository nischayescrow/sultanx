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

/** BF68 item 5: an empty reason is left out of the request (the reason is optional here). */
const reasonOf = (reason?: string): string | undefined => reason?.trim() || undefined;

export const fetchAppStatus = () => api.get<{ data: AppStatus }>(`${BASE}/app-status`);

export const scheduleMaintenance = (body: {
  start_at: string;
  eta: string | null;
  message: LocalizedText;
  /** 3600 (1 hour before the start, never earlier; BF80). */
  banner_lead_s: number;
  reason?: string;
}) => api.post(`${BASE}/maintenance/schedule`, { ...body, reason: reasonOf(body.reason) });

export const cancelMaintenance = (reason?: string) =>
  api.delete(`${BASE}/maintenance/schedule`, { data: { reason: reasonOf(reason) } });

export const startEmergency = (body: {
  eta: string | null;
  message: LocalizedText;
  category: MaintenanceCategory;
  reason?: string;
}) => api.post(`${BASE}/maintenance/emergency`, { ...body, reason: reasonOf(body.reason) });

export const endMaintenance = (reason?: string) =>
  api.post(`${BASE}/maintenance/end`, { reason: reasonOf(reason) });

export const updateVersionPolicy = (body: {
  msv?: number | null;
  recommended?: number | null;
  latest?: number | null;
  store_urls?: { android?: string | null; ios?: string | null };
  reason?: string;
}) => api.patch(`${BASE}/version-policy`, { ...body, reason: reasonOf(body.reason) });

export const registerRelease = (body: {
  build: number;
  released_at?: string;
  reason?: string;
}) => api.post(`${BASE}/version-policy/releases`, { ...body, reason: reasonOf(body.reason) });
