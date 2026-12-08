/**
 * Staff roles and page access. Mirrors the admin backend
 * (backend/src/common/access/permissions.ts); keep both in step.
 * The backend decides every request; this only shapes the menu and redirects.
 */
export const StaffRole = {
  ADMIN: 1,
  LIVE_OPS: 2,
  DESIGN: 3,
  MARKETING: 4,
  VIEWER: 5,
  LEAD: 6,
  SUPPORT: 7,
  /** M26d · ADM-47: gives RC, RG and items to test accounts only. */
  QA: 8,
} as const;

export type StaffRoleValue = (typeof StaffRole)[keyof typeof StaffRole];

export const STAFF_ROLE_LABELS: Record<number, string> = {
  [StaffRole.ADMIN]: "Admin",
  [StaffRole.LIVE_OPS]: "Live Ops",
  [StaffRole.DESIGN]: "Design",
  [StaffRole.MARKETING]: "Marketing",
  [StaffRole.VIEWER]: "Viewer",
  [StaffRole.LEAD]: "Lead",
  [StaffRole.SUPPORT]: "Support",
  [StaffRole.QA]: "QA",
};

/** Role names as the backend sends them (e.g. config `editors`). */
export const STAFF_ROLE_KEYS: Record<number, string> = {
  [StaffRole.ADMIN]: "ADMIN",
  [StaffRole.LIVE_OPS]: "LIVE_OPS",
  [StaffRole.DESIGN]: "DESIGN",
  [StaffRole.MARKETING]: "MARKETING",
  [StaffRole.VIEWER]: "VIEWER",
  [StaffRole.LEAD]: "LEAD",
  [StaffRole.SUPPORT]: "SUPPORT",
  [StaffRole.QA]: "QA",
};

export type AdminArea =
  | "dashboard"
  | "liveops"
  | "design"
  | "progression"
  | "catalog"
  | "store"
  | "players"
  | "social"
  /** Crew Config: ADMIN, DESIGN, LIVE_OPS edit (user 2026-12-08); never SUPPORT. */
  | "crewConfig"
  | "notifications"
  | "audit"
  | "staff"
  | "testAccounts";

export type AccessLevel = "read" | "write";

type Grants = Partial<Record<AdminArea, AccessLevel>>;

const MATRIX: Record<number, Grants> = {
  [StaffRole.LIVE_OPS]: {
    dashboard: "read",
    liveops: "write",
    design: "read",
    progression: "read",
    catalog: "read",
    store: "write",
    players: "read",
    social: "read",
    crewConfig: "write",
    notifications: "write",
    audit: "read",
  },
  [StaffRole.DESIGN]: {
    dashboard: "read",
    liveops: "read",
    design: "write",
    progression: "write",
    catalog: "write",
    store: "write",
    players: "read",
    social: "read",
    crewConfig: "write",
    // Read-only notification boards the game opens to DESIGN (see push-access.ts).
    notifications: "read",
    audit: "read",
  },
  [StaffRole.MARKETING]: { dashboard: "read", notifications: "write" },
  [StaffRole.VIEWER]: { dashboard: "read", notifications: "read" },
  // LEAD (Live Ops manager) reads config and approves (admin decisions 2026-10-22).
  [StaffRole.LEAD]: {
    dashboard: "read",
    liveops: "read",
    design: "read",
    progression: "read",
    notifications: "write",
    audit: "read",
  },
  // SUPPORT: Crews only, never Crew Config (QA TC-736 / TC-743, 2026-12-08).
  [StaffRole.SUPPORT]: { dashboard: "read", players: "write", social: "write" },
  // QA (M26d, ADM-47): Player Lookup + the ADM-17b gift form only (nav.config).
  [StaffRole.QA]: { players: "read", testAccounts: "write" },
};

export const canAccess = (
  role: number | null | undefined,
  area: AdminArea,
  level: AccessLevel = "read",
): boolean => {
  if (role === StaffRole.ADMIN) return true;
  const granted = MATRIX[role ?? -1]?.[area];
  if (!granted) return false;
  return level === "read" || granted === "write";
};
