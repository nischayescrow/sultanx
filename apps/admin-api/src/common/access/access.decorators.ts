import { SetMetadata } from '@nestjs/common';
import type { AccessLevel, AdminArea } from './permissions';

export const ACCESS_KEY = 'adminAccess';

export type AccessRule =
  | { kind: 'public' }
  | { kind: 'anyStaff' }
  | { kind: 'adminOnly' }
  | { kind: 'area'; area: AdminArea; level?: AccessLevel };

/** No sign-in needed (login, signup, refresh, health). */
export const PublicRoute = () =>
  SetMetadata<string, AccessRule>(ACCESS_KEY, { kind: 'public' });

/** Any signed-in staff role (own session, translation helper). */
export const AnyStaff = () =>
  SetMetadata<string, AccessRule>(ACCESS_KEY, { kind: 'anyStaff' });

/** ADMIN only. Also the default for routes with no rule. */
export const AdminOnly = () =>
  SetMetadata<string, AccessRule>(ACCESS_KEY, { kind: 'adminOnly' });

/**
 * Requires the role to have `area`. GET/HEAD need read, everything else
 * needs write, unless `level` forces one.
 */
export const RequirePermission = (area: AdminArea, level?: AccessLevel) =>
  SetMetadata<string, AccessRule>(ACCESS_KEY, { kind: 'area', area, level });
