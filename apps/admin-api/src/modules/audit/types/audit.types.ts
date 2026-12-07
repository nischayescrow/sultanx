/**
 * Same row shape as DriftGame's `admin_audit_log`
 * (DriftGame backend/src/modules/admin-audit/types/admin-audit.types.ts),
 * so both apps write one permanent log (Lobby_Config R9–R11, Maintenance R14).
 */
export enum AuditSource {
  HTTP = 'http',
  SERVICE = 'service',
}

export enum AuditOutcome {
  OK = 'ok',
  ERROR = 'error',
}

/** UserRole name, or `SYSTEM` when no staff user is involved. */
export type AuditRole = string;

/** Old → new values a service attaches with `AuditService.record()`. */
export interface AuditChange {
  /** What changed: `config:<key>`, `config:<key>@v<n>` or `<collection>:<id>`. */
  target: string;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

export interface AuditEntry {
  actorId: string | null;
  role: AuditRole;
  source: AuditSource;
  route: string | null;
  method: string | null;
  target: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  outcome: AuditOutcome;
  error: string | null;
  params: Record<string, unknown> | null;
  query: Record<string, unknown> | null;
  ip: string | null;
  at: Date;
}

/** The row being built for the current admin call. */
export interface AuditDraft {
  entry: AuditEntry;
  /** True once a service attached a change; later changes get their own row. */
  hasChange: boolean;
}
