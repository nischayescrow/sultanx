import {
  Injectable,
  NestMiddleware,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService } from '@/modules/auth/auth.service';
import { TokenService } from '@/modules/auth/token.service';

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    private readonly tokenService: TokenService,
    private readonly authService: AuthService,
  ) {}

  async use(req: FastifyRequest, res: FastifyReply, next: () => void) {
    try {
      const authorization = req.headers.authorization;
      const token = authorization?.split(' ')[1];

      console.log(
        'Middleware-path: ',
        req.url,
        'token: ',
        token?.slice(0, 10) + '...',
      );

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

      next();
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
