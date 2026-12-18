import type { AdminArea } from "../../lib/access/permissions";

/** One row of the shared admin audit log (admin + DriftGame staff actions). */
export type AuditRow = {
  id: string;
  actorId: string | null;
  actorName: string;
  /** SX-81: the staff member a `staff:` row is about ("Name · role"); null otherwise. */
  targetName?: string | null;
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

/**
 * ADM-39 module chips = the admin menu areas (`AdminArea` in
 * `lib/access/permissions.ts`), Maulik §103 #2. Labels follow the menu.
 */
export const AUDIT_MODULES = [
  "Live Ops",
  "Design",
  "Season & Pass",
  "Catalog",
  "Store",
  "Players",
  "Social",
  "Notifications",
  "Audit",
] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];

/** The server's module key (admin area) per chip; rows store it or are mapped on read, filtered server-side. */
export const AUDIT_MODULE_KEY: Record<AuditModule, AdminArea> = {
  "Live Ops": "liveops",
  Design: "design",
  "Season & Pass": "progression",
  Catalog: "catalog",
  Store: "store",
  Players: "players",
  Social: "social",
  Notifications: "notifications",
  Audit: "audit",
};

/** The chip label of a row's module; a row no area matches shows under All only. */
export const auditModule = (row: Pick<AuditRow, "module"> & { target?: string | null }): AuditModule | "Staff" | "Other" =>
  // SX-81: staff changes (ADM-47, Audit area) read "Staff"; the Audit chip still finds them.
  row.target?.startsWith("staff:")
    ? "Staff"
    : (AUDIT_MODULES.find((m) => AUDIT_MODULE_KEY[m] === row.module) ?? "Other");
