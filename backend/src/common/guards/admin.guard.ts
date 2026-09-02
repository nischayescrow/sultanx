import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { UserService } from '@/modules/user/user.service';

/**
 * Restricts a route to admin accounts (`user.role === ADMIN`).
 * Requires AuthGuard to run first so `req.user` is set.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly userService: UserService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<FastifyRequest>();

    if (!req.user) {
      throw new UnauthorizedException();
    }

    const isAdmin = await this.userService.isAdmin(req.user);
    if (!isAdmin) {
      throw new ForbiddenException('Admin access required!');
    }

    return true;
  }
}
