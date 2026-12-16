import {
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from '@/modules/auth/auth.service';
import { TokenService } from '@/modules/auth/token.service';
import { isStaffRole, UserAccStatus } from '@/modules/user/schemas/user.schema';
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
      // BF68 A3: a deactivated account is refused even while a session or
      // token of it is still around (sign-in race, a write outside the panel).
      if (account.data.accStatus !== UserAccStatus.ACTIVE) {
        throw new UnauthorizedException('This account is not active!');
      }
      const role = account.data.role;
      if (!isStaffRole(role)) {
        throw new UnauthorizedException();
      }
      // What each role may open is decided per route by PermissionGuard.
      req.staffRole = role;

      next();
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
