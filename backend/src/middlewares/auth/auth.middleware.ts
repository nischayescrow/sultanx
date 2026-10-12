import {
  ForbiddenException,
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from '@/modules/auth/auth.service';
import { TokenService } from '@/modules/auth/token.service';
import { isStaffRole, UserRole } from '@/modules/user/schemas/user.schema';
import { UserService } from '@/modules/user/user.service';

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    private readonly tokenService: TokenService,
    private readonly authService: AuthService,
    private readonly userService: UserService,
  ) {}

  async use(req: Request, res: Response, next: () => void) {
    try {
      const authorization = req.headers.authorization;
      const token = authorization?.split(' ')[1];

      console.log('Middleware-path: ', req.originalUrl);
      console.log('authorization: ', authorization);

      if (
        !authorization ||
        authorization?.split(' ')[0] !== 'Bearer' ||
        !token
      ) {
        throw new UnauthorizedException();
      }

      const tokenDecoded = await this.tokenService.verifyAccessToken(token);

      if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
        throw new UnauthorizedException();
      }

      const isValidSession = await this.authService.verifySession(
        tokenDecoded.session_id,
        tokenDecoded.user_id,
      );

      if (!isValidSession) {
        throw new UnauthorizedException(
          'No active session, please login again!',
        );
      }

      req.user = tokenDecoded.user_id;
      req.session = tokenDecoded.session_id;

      const account = await this.userService.findById(tokenDecoded.user_id);
      const role = account.data.role;
      if (!isStaffRole(role)) {
        throw new UnauthorizedException();
      }
      const path = req.originalUrl.split('?')[0];
      const pushOnly =
        path.includes('/admin/push-notification') || path.includes('/auth/');
      if (role !== UserRole.ADMIN && !pushOnly) {
        throw new ForbiddenException(
          'This account can only open push notifications',
        );
      }

      next();
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
