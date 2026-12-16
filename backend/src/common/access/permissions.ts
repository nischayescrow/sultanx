import { UserRole } from '@/modules/user/schemas/user.schema';

/**
 * Admin areas, grouped by GDD domain. Each admin controller declares one with
 * `@RequirePermission(area)`. Routes without a declaration are ADMIN-only.
 *
 * - dashboard:     ops summary (every staff role)
 * - liveops:       game modes, maintenance/version, car grab, feedback questions
 *                  (Lobby Config R8 / Maintenance R14: Admin or Live-Ops)
 * - design:        scoring, rank and challenge reward values (design changes)
 * - progression:   season, missions, daily reward, levels, ranks, achievements,
 *                  leaderboards
 * - catalog:       asset data, game data, cars
 * - store:         store, plate auctions and leases
 * - players:       player accounts, wallets, history, deletion requests
 * - social:        crews
 * - crewConfig:    Crew Config (crew limits, emblem IDs; Crew System R2, R6,
 *                  R8): ADMIN, DESIGN and LIVE_OPS edit (user 2026-12-08, the
 *                  game's `crew` config key editors); no LEAD approval (Lobby
 *                  Config R11); never SUPPORT (roles 4-7 have no game config)
 * - notifications: push campaigns (DriftGame narrows this per action)
 * - audit:         the shared admin audit log: ADMIN and LEAD only (open,
 *                  search and export; BF68 item 8, Ashish §88)
 * - testAccounts:  ADM-17b gifts to QA test accounts (M26d; the flag itself
 *                  is ADMIN-only)
 */
export type AdminArea =
  | 'dashboard'
  | 'liveops'
  | 'design'
  | 'progression'
  | 'catalog'
  | 'store'
  | 'players'
  | 'social'
  | 'crewConfig'
  | 'notifications'
  | 'audit'
  | 'testAccounts';

export type AccessLevel = 'read' | 'write';

type Grants = Partial<Record<AdminArea, AccessLevel>>;

const MATRIX: Record<number, Grants> = {
  [UserRole.LIVE_OPS]: {
    dashboard: 'read',
    liveops: 'write',
    design: 'read',
    progression: 'read',
    catalog: 'read',
    store: 'write',
    players: 'read',
    social: 'read',
    crewConfig: 'write',
    notifications: 'write',
  },
  [UserRole.DESIGN]: {
    dashboard: 'read',
    liveops: 'read',
    design: 'write',
    progression: 'write',
    catalog: 'write',
    store: 'write',
    players: 'read',
    social: 'read',
    crewConfig: 'write',
    // DriftGame lets DESIGN read the scheduler, monitor, segments, analytics
    // and guardrails (M07 role matrix); the game narrows it per route.
    notifications: 'read',
  },
  [UserRole.MARKETING]: { dashboard: 'read', notifications: 'write' },
  [UserRole.VIEWER]: { dashboard: 'read', notifications: 'read' },
  // LEAD (Live Ops manager) reads config and approves (admin decisions 2026-10-22).
  [UserRole.LEAD]: {
    dashboard: 'read',
    liveops: 'read',
    design: 'read',
    progression: 'read',
    notifications: 'write',
    audit: 'read',
  },
  // SUPPORT: Crews only, never Crew Config (QA TC-736 / TC-743, 2026-12-08).
  [UserRole.SUPPORT]: { dashboard: 'read', players: 'write', social: 'write' },
  // QA (M26d, ADM-47): opens a player (ADM-17a/b) and gives RC, RG and items
  // to test accounts only; no game rights, no flag, no dashboard.
  [UserRole.QA]: { players: 'read', testAccounts: 'write' },
};

export const levelForMethod = (method: string): AccessLevel =>
  ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) ? 'read' : 'write';

export const canAccess = (
  role: UserRole | null | undefined,
  area: AdminArea,
  level: AccessLevel,
): boolean => {
  if (role === UserRole.ADMIN) return true;
  const granted = MATRIX[role ?? -1]?.[area];
  if (!granted) return false;
  return level === 'read' || granted === 'write';
};

/** Areas a role can open, for the frontend menu. */
export const grantsFor = (role: UserRole | null | undefined): Grants => {
  if (role === UserRole.ADMIN) {
    const all: Grants = {};
    for (const area of [
      'dashboard',
      'liveops',
      'design',
      'progression',
      'catalog',
      'store',
      'players',
      'social',
      'crewConfig',
      'notifications',
      'audit',
      'testAccounts',
    ] as AdminArea[]) {
      all[area] = 'write';
    }
    return all;
  }
  return { ...(MATRIX[role ?? -1] ?? {}) };
};
