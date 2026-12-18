import api from "../../../lib/api";
import type {
  CalendarMonth,
  Campaign,
  CampaignBody,
  CampaignExperiment,
  CampaignSchedule,
  CapsPreview,
  CatalogItem,
  CategoryHealth,
  Guardrails,
  KillSwitchState,
  LintIssue,
  MediaStatus,
  Monitor,
  NotifTemplate,
  OptoutTicker,
  Scorecard,
  Segment,
  SegmentPreview,
  SegmentRequest,
  TestDevice,
  TestSendQuota,
  TestSendResult,
} from "../notif.type";

/** ADM-22…29: the admin proxy to DriftGame's notification admin API (`/admin/notif` → `/v1/admin`). */
const BASE = "/admin/notif";
type One<T> = { data: T };

export const fetchCatalog = () => api.get<One<CatalogItem[]>>(`${BASE}/catalog`);

/** BF14: the LY-05 campaign tests (read from the game's `ab` registry). */
export const fetchCampaignExperiments = () => api.get<One<CampaignExperiment[]>>(`${BASE}/experiments`);

export const lintCopy = (body: {
  nt: string;
  title_en: string;
  body_en: string;
  cta_en?: string | null;
  title_ar?: string | null;
  body_ar?: string | null;
  vars?: Record<string, string>;
}) => api.post<One<LintIssue[]>>(`${BASE}/lint`, body);

// Templates + test send (ADM-23)
export const fetchTemplates = (nt?: string) =>
  api.get<One<NotifTemplate[]>>(`${BASE}/templates`, { params: nt ? { nt } : {} });

export const createTemplate = (body: {
  nt: string;
  variant: string;
  locale: "en" | "ar";
  title: string;
  body: string;
  cta: string;
  tone?: string | null;
  /** Push image URL from "Upload image" only; the game refuses any other URL (§105 NEW-14). */
  image_url?: string | null;
}) => api.post<One<NotifTemplate>>(`${BASE}/templates`, body);

export const submitTemplate = (id: string) =>
  api.post<One<NotifTemplate>>(`${BASE}/templates/${id}/submit`, {});

export const approveTemplate = (id: string, password: string) =>
  api.post<One<NotifTemplate>>(`${BASE}/templates/${id}/approve`, { password });

export const archiveTemplate = (id: string) =>
  api.post<One<NotifTemplate>>(`${BASE}/templates/${id}/archive`, {});

export const fetchTestDevices = () => api.get<One<TestDevice[]>>(`${BASE}/test-devices`);

export const addTestDevice = (player_id: string, label: string) =>
  api.post(`${BASE}/test-devices`, { player_id, label });

export const removeTestDevice = (id: string) => api.delete(`${BASE}/test-devices/${id}`);

export const testSend = (body: {
  template_id?: string;
  nt?: string;
  variant?: string;
  variables: Record<string, string>;
  device_ids: string[];
}) => api.post<One<TestSendResult>>(`${BASE}/test-send`, body);

// Campaigns (ADM-22, 24, 25)
export const fetchCampaigns = (params: { status?: string; nt?: string; page?: number; limit?: number }) =>
  api.get<{ data: Campaign[]; total: number }>(`${BASE}/campaigns`, { params });

export const fetchCampaign = (id: string) => api.get<One<Campaign>>(`${BASE}/campaigns/${id}`);

export const createCampaign = (body: CampaignBody) =>
  api.post<One<Campaign>>(`${BASE}/campaigns`, body);

export const updateCampaign = (id: string, body: CampaignBody) =>
  api.patch<One<Campaign>>(`${BASE}/campaigns/${id}`, body);

export const submitCampaign = (id: string) =>
  api.post<One<Campaign>>(`${BASE}/campaigns/${id}/submit`, {});

export const approveCampaign = (id: string, password: string, comment: string | null) =>
  api.post<One<Campaign>>(`${BASE}/campaigns/${id}/approve`, { password, comment });

export const requestChanges = (id: string, comment: string) =>
  api.post<One<Campaign>>(`${BASE}/campaigns/${id}/request-changes`, { comment });

export const pauseCampaign = (id: string, reason: string) =>
  api.post<One<Campaign>>(`${BASE}/campaigns/${id}/pause`, { reason });

export const resumeCampaign = (id: string) =>
  api.post<One<Campaign>>(`${BASE}/campaigns/${id}/resume`, {});

export const cancelCampaign = (id: string, reason: string) =>
  api.post<One<Campaign>>(`${BASE}/campaigns/${id}/cancel`, { reason });

export const rescheduleCampaign = (id: string, schedule: CampaignSchedule) =>
  api.post<One<Campaign>>(`${BASE}/campaigns/${id}/reschedule`, { schedule });

/** TC-887 · ADM-24 drag preview: players in both audiences on `date` (game counts segment members). */
export type CampaignClash = {
  campaign_id: string;
  date: string;
  audience: number;
  daily_cap: number;
  campaigns: { id: string; name: string; nt: string; segment_id: string; shared_players: number }[];
  shared_players: number;
  players_over_daily_cap: number;
  /** Segments the game cannot list yet (counted as 0). */
  uncounted: string[];
};
export const fetchCampaignClash = (id: string, date: string) =>
  api.get<One<CampaignClash>>(`${BASE}/campaigns/${id}/clash`, { params: { date } });

export const fetchCapsPreview = (segment_id: string) =>
  api.get<One<CapsPreview>>(`${BASE}/campaigns/caps-preview`, { params: { segment_id } });

export const fetchMonitor = () => api.get<One<Monitor>>(`${BASE}/campaigns/running`);

export const fetchSchedule = (month: string) =>
  api.get<One<CalendarMonth>>(`${BASE}/schedule`, { params: { month } });

// Segments, kill switch, guardrails, analytics (ADM-26…29)
export const fetchSegments = () => api.get<One<Segment[]>>(`${BASE}/segments`);

export const fetchSegmentPreview = (id: string) =>
  api.get<One<SegmentPreview>>(`${BASE}/segments/${id}/preview`);

export const fetchKillSwitch = () => api.get<One<KillSwitchState>>(`${BASE}/killswitch`);

export const setKillSwitch = (body: {
  scope: string;
  enabled: boolean;
  reason: string;
  password: string;
}) => api.post<One<KillSwitchState>>(`${BASE}/killswitch`, body);

export const fetchGuardrails = () => api.get<One<Guardrails>>(`${BASE}/guardrails`);

export const fetchScorecard = (id: string) =>
  api.get<One<Scorecard>>(`${BASE}/analytics/campaign/${id}`);

export const fetchCategoryHealth = () =>
  api.get<One<CategoryHealth>>(`${BASE}/analytics/categories`);

// BF34b: test-send quota, opt-out ticker, segment requests, image upload
export const fetchTestSendQuota = () => api.get<One<TestSendQuota>>(`${BASE}/test-send/quota`);

export const fetchOptoutTicker = () => api.get<One<OptoutTicker>>(`${BASE}/optout-ticker`);

export const fetchSegmentRequests = () => api.get<One<SegmentRequest[]>>(`${BASE}/segments/requests`);

export const createSegmentRequest = (body: { name: string; logic: string; use: string | null; reason: string }) =>
  api.post<One<SegmentRequest>>(`${BASE}/segments/requests`, body);

/**
 * Maulik §108 #7: ADMIN moves a request one step (In build may name the library segment id).
 * §109: or rejects it from Requested / In build, reason required.
 */
export const moveSegmentRequest = (
  id: string,
  body: { status: "in_build" | "live" | "rejected"; segment_id?: string | null; reason?: string | null },
) => api.post<One<SegmentRequest>>(`${BASE}/segments/requests/${encodeURIComponent(id)}/status`, body);

export const fetchMediaStatus = () => api.get<One<MediaStatus>>(`${BASE}/media/status`);

export const uploadImage = (body: { content_type: "image/png" | "image/jpeg"; data_base64: string }) =>
  api.post<One<{ url: string; key: string; bytes: number }>>(`${BASE}/media/images`, body);
