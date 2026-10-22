import {
  applyDecorators,
  SetMetadata,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AdminGuard } from '@/common/guards/admin.guard';
import { AdminAuditInterceptor } from '@/common/interceptors/admin-audit.interceptor';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { ADMIN_READ_KEY, ADMIN_ROLES_KEY } from './admin-roles.constant';

/**
 * Staff-only route with an audit entry per call. ADMIN always passes; pass
 * extra roles to also allow LIVE_OPS and/or DESIGN, e.g.
 * `@AdminOnly(UserRole.LIVE_OPS)` for Lobby Config routes.
 * With no arguments the route is ADMIN-only (dev/ops seed and reset routes).
 */
export function AdminOnly(...roles: UserRole[]) {
  return applyDecorators(
    SetMetadata(ADMIN_ROLES_KEY, roles),
    UseGuards(AdminGuard),
    UseInterceptors(AdminAuditInterceptor),
  );
}

/**
 * Staff-only read with the same role rule as `@AdminOnly`, but no audit row:
 * the permanent log records changes (Lobby_Config rule 9), and the admin
 * website reads config on every page. Use only on handlers that change
 * nothing (never on the legacy GET seed/reset routes).
 */
export function AdminRead(...roles: UserRole[]) {
  return applyDecorators(
    SetMetadata(ADMIN_ROLES_KEY, roles),
    SetMetadata(ADMIN_READ_KEY, true),
    UseGuards(AdminGuard),
  );
}
