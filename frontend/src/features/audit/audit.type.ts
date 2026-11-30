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

const CONFIG_MODULE: Record<string, AuditModule> = {
  lobby: "Lobby Config",
  club_car_grab: "Lobby Config",
  popups: "Lobby Config",
  matchmaking: "Lobby Config",
  bot_skill: "Lobby Config",
  maintenance: "Release",
  version_policy: "Release",
  flags: "Release",
  prosperity: "Prosperity",
  notif_guardrails: "Notifications",
  ab_roles: "Experiments",
};

/**
 * The module of a row, derived from its target (`config:<key>`, `notif:…`,
 * `user:…`). The audit row has no module field (ADM-39 / A-G25), so this is a
 * display grouping only. "Other" rows (e.g. staff) only show under All.
 */
export const auditModule = (target: string | null): AuditModule | "Other" => {
  if (!target) return "Other";
  const [kind, rest = ""] = target.split(":");
  if (kind === "config") {
    const key = rest.split("@")[0];
    if (key.startsWith("ab_") || key.startsWith("experiment")) return "Experiments";
    if (key.startsWith("notif")) return "Notifications";
    return CONFIG_MODULE[key] ?? "Live ops";
  }
  if (kind === "notif") return "Notifications";
  if (kind === "user" || kind === "inventory" || kind === "iap_review" || kind === "player") return "Players";
  if (kind === "experiment" || kind === "ab") return "Experiments";
  if (kind === "catalog" || kind === "auction" || kind === "dropday") return "Live ops";
  return "Other";
};
