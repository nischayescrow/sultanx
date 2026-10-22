import api from "../../../lib/api";
import type { AuditFilters } from "../audit.type";

const query = (filters: AuditFilters, extra: Record<string, string> = {}) => {
  const params = new URLSearchParams(extra);
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  return params.toString();
};

export const searchAudit = (filters: AuditFilters, limit: number, page: number) =>
  api.get(
    `/admin/audit/search?${query(filters, { limit: String(limit), page: String(page) })}`,
  );

export const exportAudit = (filters: AuditFilters) =>
  api.get(`/admin/audit/export?${query(filters)}`);
