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
  /** BF34b #6: module key, stored by the game or derived by the BFF. */
  module?: string;
  at: string;
};

export type AuditFilters = {
  actor?: string;
  /** Exact target, or a prefix ending in `*` (e.g. `config:*`). */
  target?: string;
  route?: string;
  outcome?: "" | "ok" | "error";
  /** BF34b #6: module key (see AUDIT_MODULE_KEY). */
  module?: string;
  from?: string;
  to?: string;
};

/**
 * Row 33 (Ashish FINAL): the game files a Captain's moderation decisions
 * (report Dismiss / Suspend / Remove Username, Block, Unblock) under
 * `player:<Player ID>`; ADM-18b / 18c link to ADM-39 filtered to it.
 */
export const captainAuditHref = (playerId: string) =>
  `/audit?${new URLSearchParams({ target: `player:${playerId}` }).toString()}`;

/** Module chips of the ADM-39 board (Admin canvas config master, `audit` view). */
export const AUDIT_MODULES = [
  "Lobby Config",
  "Release",
  "Prosperity",
  "Live ops",
  "Players",
  "Notifications",
  "Experiments",
] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];

/** BF34b #6: the server's module key per chip (rows store or derive it; filtered server-side). */
export const AUDIT_MODULE_KEY: Record<AuditModule, string> = {
  "Lobby Config": "lobby_config",
  Release: "release",
  Prosperity: "prosperity",
  "Live ops": "live_ops",
  Players: "players",
  Notifications: "notifications",
  Experiments: "experiments",
};

/** The chip label of a row's module; "Other" rows (e.g. staff) only show under All. */
export const auditModule = (row: Pick<AuditRow, "module">): AuditModule | "Other" =>
  AUDIT_MODULES.find((m) => AUDIT_MODULE_KEY[m] === row.module) ?? "Other";
