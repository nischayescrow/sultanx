import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { isStaffRole, UserRole } from '@/modules/user/schemas/user.schema';
import { ACCESS_KEY, type AccessRule } from './access.decorators';
import { canAccess, levelForMethod } from './permissions';

/**
 * Global guard. Runs after AuthMiddleware, which sets `req.staffRole`.
 * A handler rule overrides the controller rule; no rule means ADMIN only.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;

    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(
      ACCESS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (rule?.kind === 'public') return true;

    const req = context.switchToHttp().getRequest<Request>();
    const role = req.staffRole;
    if (!isStaffRole(role)) throw new UnauthorizedException();
    if (role === UserRole.ADMIN) return true;

    const allowed =
      rule?.kind === 'anyStaff' ||
      (rule?.kind === 'area' &&
        canAccess(role, rule.area, rule.level ?? levelForMethod(req.method)));

    if (!allowed) {
      throw new ForbiddenException('Your role cannot do that');
    }
    return true;
  }
}
