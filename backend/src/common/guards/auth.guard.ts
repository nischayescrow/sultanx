import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { IS_PUBLIC_KEY } from '@/common/decorators/public.decorator';
import {
  parseLanguage,
  requestContext,
} from '@/common/request-context/request-context';
import { AuthService } from '@/modules/auth/auth.service';
import { TokenService } from '@/modules/auth/token.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly authService: AuthService,
  ) {}

  /** Validates Bearer access token, active Redis session, and fills request CLS. */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const authorization = req.headers.authorization;
    const token = authorization?.split(' ')[1];

    console.log(
      'AuthGuard-path: ',
      req.url,
      'token: ',
      token ? token.slice(0, 10) + '...' : 'missing',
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

    const session = await this.authService.verifySession(
      tokenDecoded.session_id,
      tokenDecoded.user_id,
    );

    if (!session) {
      throw new UnauthorizedException(
        'No active session, please login again!',
      );
    }

    req.user = tokenDecoded.user_id;

    const store = requestContext.getStore();
    if (store) {
      store.userId = tokenDecoded.user_id;
      const lang = parseLanguage(session.lang);
      if (lang) {
        store.lang = lang;
      }
    }

    return true;
  }
}
