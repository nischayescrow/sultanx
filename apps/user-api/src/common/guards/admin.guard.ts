import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { UserService } from '@/modules/user/user.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { ADMIN_ROLES_KEY } from '@/common/decorators/admin-roles.constant';

/**
 * Restricts a route to staff accounts. ADMIN always passes; other roles pass
 * only when listed on the route via `@AdminOnly(...roles)`.
 * Requires AuthGuard to run first so `req.user` is set.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    private readonly userService: UserService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<FastifyRequest>();

    if (!req.user) {
      throw new UnauthorizedException();
    }

    const extraRoles =
      this.reflector.getAllAndOverride<UserRole[] | undefined>(
        ADMIN_ROLES_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? [];
    const allowed = [...new Set([UserRole.ADMIN, ...extraRoles])];

    // ADMIN-only routes keep the original isAdmin check.
    let role: UserRole | null;
    if (allowed.length === 1) {
      role = (await this.userService.isAdmin(req.user)) ? UserRole.ADMIN : null;
    } else {
      role = await this.userService.getStaffRole(req.user);
    }
    if (role === null || !allowed.includes(role)) {
      throw new ForbiddenException('Admin access required!');
    }

    // AdminAuditInterceptor records the caller's role on the audit row.
    req.staffRole = role;
    return true;
  }
}
