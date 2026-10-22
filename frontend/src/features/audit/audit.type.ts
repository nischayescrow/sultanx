/** One row of the shared admin audit log (admin + DriftGame staff actions). */
export type AuditRow = {
  id: string;
  actorId: string | null;
  actorName: string;
  role: string;
  source: "http" | "service";
  route: string | null;
  method: string | null;
  target: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  outcome: "ok" | "error";
  error: string | null;
  at: string;
};

export type AuditFilters = {
  actor?: string;
  /** Exact target, or a prefix ending in `*` (e.g. `config:*`). */
  target?: string;
  route?: string;
  outcome?: "" | "ok" | "error";
  from?: string;
  to?: string;
};
