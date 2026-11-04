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
