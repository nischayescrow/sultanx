import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { UserService } from '@/modules/user/user.service';
import { canPush, permissionForRequest } from './notification-access';

@Injectable()
export class PushAccessGuard implements CanActivate {
  constructor(private readonly userService: UserService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const role =
      req.staffRole ??
      (await this.userService.findById(String(req.user ?? ''))).data.role;
    const action = permissionForRequest(req.method, req.originalUrl || req.url);
    if (!canPush(role, action)) {
      throw new ForbiddenException('You cannot do that with this account');
    }
    return true;
  }
}
