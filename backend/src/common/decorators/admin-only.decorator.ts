import { applyDecorators, UseGuards } from '@nestjs/common';
import { AdminGuard } from '@/common/guards/admin.guard';

/** Player game API must not use this — wire admin routes in the admin app instead. */
export function AdminOnly() {
  return applyDecorators(UseGuards(AdminGuard));
}
