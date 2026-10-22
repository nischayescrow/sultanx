import api from "../../../lib/api";
import type { PushDataPair, PushPlayerFilter } from "../push-notification.type";

export type PushContentPayload = {
  titleEn: string;
  bodyEn: string;
  titleAr?: string;
  bodyAr?: string;
  deepLink?: string;
  imageUrl?: string;
  data?: PushDataPair[];
  ntId?: string;
  variant?: string;
  scheduleMode?: number;
  localTime?: boolean;
  holdoutPercent?: number;
  variantB?: string;
  splitPercent?: number;
  repeatEvery?: number;
  audienceType?: number;
  playerIds?: string[];
  groupId?: string;
  crewId?: string;
  segmentId?: string;
  playerFilter?: PushPlayerFilter;
  scheduledAt?: string;
};

export const searchGroups = (text: string, limit: number, page: number) =>
  api.get(
    `/admin/push-notification/group/search?text=${encodeURIComponent(text)}&limit=${limit}&page=${page}`,
  );

export const createGroup = (data: { name: string; note?: string }) =>
  api.post(`/admin/push-notification/group/create`, data);

export const updateGroup = (
  id: string,
  data: { name?: string; note?: string },
) => api.patch(`/admin/push-notification/group/update/${id}`, data);

export const deleteGroup = (id: string) =>
  api.delete(`/admin/push-notification/group/delete/${id}`);

export const listGroupMembers = (id: string, limit: number, page: number) =>
  api.get(
    `/admin/push-notification/group/${id}/members?limit=${limit}&page=${page}`,
  );

export const addGroupMembers = (id: string, userIds: string[]) =>
  api.post(`/admin/push-notification/group/${id}/members`, { userIds });

export const removeGroupMember = (id: string, userId: string) =>
  api.delete(`/admin/push-notification/group/${id}/members/${userId}`);

export const searchCampaigns = (
  text: string,
  status: string,
  limit: number,
  page: number,
) =>
  api.get(
    `/admin/push-notification/campaign/search?text=${encodeURIComponent(text)}&status=${status}&limit=${limit}&page=${page}`,
  );

export const fetchCampaign = (id: string) =>
  api.get(`/admin/push-notification/campaign/find/${id}`);

export const saveDraft = (data: PushContentPayload) =>
  api.post(`/admin/push-notification/campaign/draft`, data);

export const updateDraft = (id: string, data: PushContentPayload) =>
  api.patch(`/admin/push-notification/campaign/update/${id}`, data);

export const sendCampaign = (
  data: PushContentPayload & { id?: string; idempotencyKey?: string },
) => api.post(`/admin/push-notification/campaign/send`, data);

export const submitCampaignReview = (
  data: PushContentPayload & { id?: string; idempotencyKey?: string },
) => api.post(`/admin/push-notification/campaign/review`, data);

export const fetchCampaignReview = (id: string) =>
  api.get(`/admin/push-notification/campaign/review/${id}`);

export const approveCampaign = (
  id: string,
  data: { variables?: { key: string; value: string }[] },
) => api.post(`/admin/push-notification/campaign/approve/${id}`, data);

export const returnCampaign = (id: string, comment: string) =>
  api.post(`/admin/push-notification/campaign/return/${id}`, { comment });

export const sendTest = (data: {
  ntId: string;
  variant: string;
  variables?: { key: string; value: string }[];
  userId: string;
  idempotencyKey: string;
}) => api.post(`/admin/push-notification/campaign/test`, data);

export const fetchTestPhones = () =>
  api.get(`/admin/push-notification/test-phone`);

export const addTestPhone = (data: { userId: string; label: string }) =>
  api.post(`/admin/push-notification/test-phone`, data);

export const removeTestPhone = (id: string) =>
  api.delete(`/admin/push-notification/test-phone/${id}`);

export const fetchGuardrails = () =>
  api.get(`/admin/push-notification/guardrails`);

/** Every flip re-asks the password (decision 2026-10-22). */
export const setKillSwitch = (data: { enabled: boolean; reason: string; password: string }) =>
  api.post(`/admin/push-notification/killswitch`, data);

export const updateGuardrails = (data: {
  categories: Record<string, boolean>;
  dailyCap: number;
  weeklyCap: number;
  quietStart: string;
  quietEnd: string;
  ramadanStart: string | null;
  ramadanEnd: string | null;
  ramadanWindowStart: string;
  ramadanWindowEnd: string;
  fallbackTimezone: string;
  dropNight: string | null;
  seasonEnd: string | null;
  reason: string;
}) => api.patch(`/admin/push-notification/guardrails`, data);

export const searchAudit = (
  actor: string,
  action: string,
  limit: number,
  page: number,
) =>
  api.get(
    `/admin/push-notification/audit/search?actor=${encodeURIComponent(actor)}&action=${encodeURIComponent(action)}&limit=${limit}&page=${page}`,
  );

export const exportAudit = (actor: string, action: string) =>
  api.get(
    `/admin/push-notification/audit/export?actor=${encodeURIComponent(actor)}&action=${encodeURIComponent(action)}`,
  );

export const copyCampaign = (id: string) =>
  api.post(`/admin/push-notification/campaign/copy/${id}`);

export const cancelCampaign = (id: string) =>
  api.post(`/admin/push-notification/campaign/cancel/${id}`);

export const deleteCampaign = (id: string) =>
  api.delete(`/admin/push-notification/campaign/delete/${id}`);

export const previewAudience = (data: {
  audienceType: number;
  playerIds?: string[];
  groupId?: string;
  crewId?: string;
  segmentId?: string;
  playerFilter?: PushPlayerFilter;
}) => api.post(`/admin/push-notification/campaign/preview`, data);

export const fetchSegments = () => api.get(`/admin/push-notification/segments`);

export const previewSegment = (id: string) =>
  api.get(`/admin/push-notification/segments/${encodeURIComponent(id)}/preview`);

export const fetchCalendar = (from: string, to: string) =>
  api.get(
    `/admin/push-notification/campaign/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );

export const rescheduleCampaign = (id: string, scheduledAt: string) =>
  api.post(`/admin/push-notification/campaign/reschedule/${id}`, { scheduledAt });

export const fetchRunning = () => api.get(`/admin/push-notification/campaign/running`);

export const pauseCampaign = (id: string) =>
  api.post(`/admin/push-notification/campaign/pause/${id}`);

export const resumeCampaign = (id: string) =>
  api.post(`/admin/push-notification/campaign/resume/${id}`);

export const fetchMeasuredCampaigns = () =>
  api.get(`/admin/push-notification/analytics/campaigns`);

export const fetchScorecard = (id: string) =>
  api.get(`/admin/push-notification/analytics/campaign/${id}`);

export const fetchCategoryHealth = () =>
  api.get(`/admin/push-notification/analytics/categories`);
