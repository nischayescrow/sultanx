import api from "../../../lib/api";
import type { ReportCaseDetail, ReportCaseRow } from "../report.type";

export const fetchReportCases = (params: {
  status?: string;
  reason?: string;
  page: number;
  limit: number;
}) =>
  api.get<{ data: ReportCaseRow[]; total: number; open: number }>("/admin/reports", {
    params,
  });

export const fetchReportCase = (caseId: string) =>
  api.get<{ data: ReportCaseDetail }>(`/admin/reports/${encodeURIComponent(caseId)}`);

/** ADM-18b Suspend (M13): `permanent`, or `duration_days` 1–3650. */
export const suspendReportCase = (
  caseId: string,
  body: { permanent: boolean; duration_days?: number; note?: string },
) =>
  api.post<{ data: unknown }>(`/admin/reports/${encodeURIComponent(caseId)}/suspend`, body);

export const dismissReportCase = (caseId: string, note: string) =>
  api.post<{ data: ReportCaseDetail }>(
    `/admin/reports/${encodeURIComponent(caseId)}/dismiss`,
    note.trim() ? { note: note.trim() } : {},
  );

/**
 * M21 ADM-18b Remove Username (Offensive Username/Profile only): a generated
 * name, no free Rename Card (Customer Support #9), the case closes as
 * `name_removed`.
 */
export const removeUsernameFromCase = (caseId: string, note: string) =>
  api.post<{ data: { case_id: string; username: string; rename_cards: number } }>(
    `/admin/reports/${encodeURIComponent(caseId)}/remove-username`,
    note.trim() ? { note: note.trim() } : {},
  );

/**
 * M21 round 2 · ADM-18b Remove Crew name (crew case, crew reasons only): the crew becomes
 * "Crew {crew ID}", the old name is blocked for everyone, the case closes as `name_removed`.
 */
export const removeCrewNameFromCase = (caseId: string, note: string) =>
  api.post<{ data: { case_id: string; crew_id: string; name: string } }>(
    `/admin/reports/${encodeURIComponent(caseId)}/remove-crew-name`,
    note.trim() ? { note: note.trim() } : {},
  );
