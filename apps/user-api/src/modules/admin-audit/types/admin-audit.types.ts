/** Who wrote an audit row: a staff HTTP call, or server code with no request (cron, worker). */
export enum AdminAuditSource {
  HTTP = 'http',
  SERVICE = 'service',
}

export enum AdminAuditOutcome {
  OK = 'ok',
  ERROR = 'error',
}

/** Role name stored on the row; `SYSTEM` when no staff user is involved. */
export type AdminAuditRole =
  | 'ADMIN'
  | 'LIVE_OPS'
  | 'DESIGN'
  | 'MARKETING'
  | 'VIEWER'
  | 'LEAD'
  | 'SUPPORT'
  | 'QA'
  | 'SYSTEM';

/** Old → new values captured by a service inside an admin call (`AdminAuditService.record`). */
export interface AdminAuditChange {
  /** What changed, e.g. `config:lobby.modes` or a document id. */
  target: string;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

/** One row of the permanent admin audit log (Handoff D6, Lobby_Config LC-R9–R11). */
export interface AdminAuditEntry {
  actorId: string | null;
  role: AdminAuditRole;
  source: AdminAuditSource;
  route: string | null;
  method: string | null;
  target: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  outcome: AdminAuditOutcome;
  error: string | null;
  params: Record<string, unknown> | null;
  query: Record<string, unknown> | null;
  ip: string | null;
  at: Date;
}

/**
 * The row being built for the current admin HTTP call. The interceptor puts it
 * on the request context so services can attach before/after to the same row.
 */
export interface AdminAuditDraft {
  entry: AdminAuditEntry;
  /** True once a service attached a change; later `record()` calls write their own row. */
  hasChange: boolean;
}
