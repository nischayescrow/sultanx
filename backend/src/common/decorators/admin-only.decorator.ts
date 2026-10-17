import { applyDecorators, UseGuards, UseInterceptors } from '@nestjs/common';
import { AdminGuard } from '@/common/guards/admin.guard';
import { AdminAuditInterceptor } from '@/common/interceptors/admin-audit.interceptor';

/**
 * Admin-only route (`user.role === ADMIN`) with an audit log line per call.
 * In the player API this is only for dev/ops seed and reset routes; admin features belong in DriftGameAdmin.
 */
export function AdminOnly() {
  return applyDecorators(
    UseGuards(AdminGuard),
    UseInterceptors(AdminAuditInterceptor),
  );
}
