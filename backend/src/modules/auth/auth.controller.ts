import {
  Controller,
  Get,
  Post,
  Body,
  HttpCode,
  Req,
  UnauthorizedException,
  InternalServerErrorException,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import type { FastifyRequest } from 'fastify';
import {
  AppleLoginDto,
  GoogleLoginDto,
  GuestLoginDto,
} from './dto/guestLogin.dto';
import {
  LinkAuthProviderDto,
  UnlinkAuthProviderDto,
} from './dto/linkAuthProvider.dto';
import { Public } from '@/common/decorators/public.decorator';

/** Tighter limits for auth endpoints (override global short/default).
 * Local load tests may raise via AUTH_THROTTLE_SHORT_LIMIT / AUTH_THROTTLE_LIMIT.
 */
const AUTH_THROTTLE = {
  short: {
    limit: Number(process.env.AUTH_THROTTLE_SHORT_LIMIT || 5),
    ttl: Number(process.env.AUTH_THROTTLE_SHORT_TTL_MS || 1000),
  },
  default: {
    limit: Number(process.env.AUTH_THROTTLE_LIMIT || 20),
    ttl: Number(process.env.AUTH_THROTTLE_TTL_MS || 60000),
  },
} as const;

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login/google')
  @HttpCode(HttpStatus.OK)
  /** Signs in or registers via Google Play Games auth code; returns tokens and profile. */
  async loginWithGoogle(@Body() googleLoginDto: GoogleLoginDto) {
    const loginRes = await this.authService.loginWithGoogle(googleLoginDto);

    if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login!');
    }

    return loginRes;
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login/apple')
  @HttpCode(HttpStatus.OK)
  /** Signs in or registers via Apple identity token; returns tokens and profile. */
  async loginWithApple(@Body() appleLoginDto: AppleLoginDto) {
    const loginRes = await this.authService.loginWithApple(appleLoginDto);

    if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login with apple!');
    }

    return loginRes;
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login/guest')
  @HttpCode(HttpStatus.OK)
  /** Guest sign-in: server-issued id + secret (see GuestLoginDto); legacy auth_id-only path behind GUEST_LEGACY_LOGIN. */
  async loginAsGuest(@Body() guestLoginDto: GuestLoginDto) {
    const loginRes = await this.authService.loginAsGuest(guestLoginDto);

    if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login!');
    }

    return loginRes;
  }

  @Post('link/provider')
  @HttpCode(HttpStatus.OK)
  /** Attaches Google/Apple to the logged-in user and disables guest link. */
  async linkAuthProvider(
    @Body() linkAuthProviderDto: LinkAuthProviderDto,
    @Req() req: FastifyRequest,
  ) {
    const userId = req.user;

    return this.authService.linkAuthProvider(userId, linkAuthProviderDto);
  }

  @Throttle(AUTH_THROTTLE)
  @Post('switch/provider')
  @HttpCode(HttpStatus.OK)
  /**
   * BF82 (Authentication #9, SET-10d): a guest whose link hit LINK_CONFLICT with
   * `can_switch` signs in to the provider's account; the guest is left behind for
   * good. Same body as /auth/login/google; 400 SWITCH_NOT_AVAILABLE when there is
   * no conflict to act on, 403 SWITCH_GUEST_ONLY for a signed-in account.
   */
  async switchToLinkedAccount(@Req() req: FastifyRequest) {
    const loginRes = await this.authService.switchToLinkedAccount(req.user);

    if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login!');
    }

    return loginRes;
  }

  @Post('unlink/provider')
  @HttpCode(HttpStatus.OK)
  /** Removes Google/Apple; 409 UNLINK_BLOCKED when it is the only sign-in. */
  async unlinkAuthProvider(
    @Body() unlinkAuthProviderDto: UnlinkAuthProviderDto,
    @Req() req: FastifyRequest,
  ) {
    const userId = req.user;
    return this.authService.unlinkAuthProvider(
      userId,
      unlinkAuthProviderDto.authType,
    );
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  /** Rotates access/refresh JWTs; send the refresh token as `Authorization: Bearer`. */
  async refreshTokenPost(@Req() req: FastifyRequest) {
    return this.refreshToken(req);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Get('refresh')
  @HttpCode(HttpStatus.OK)
  /** Rotates access/refresh JWTs when the Bearer refresh token matches Redis session.
   * Legacy GET form kept for the shipped Unity client (P0.2.7.2); new clients POST. */
  async refreshToken(@Req() req: FastifyRequest) {
    const authorization = req.headers.authorization;
    const refresh_token = authorization?.split(' ')[1];

    if (
      !authorization ||
      authorization?.split(' ')[0] !== 'Bearer' ||
      !refresh_token
    ) {
      throw new UnauthorizedException();
    }

    const refreshRes = await this.authService.refreshToken(refresh_token);

    if (!refreshRes || !refreshRes.access_token || !refreshRes.refresh_token) {
      throw new InternalServerErrorException('Failed to refresh!');
    }

    return refreshRes;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  /** Revokes Redis session, presence, and sets user offline. */
  async logoutUserPost(@Req() req: FastifyRequest) {
    return await this.authService.logout(req.user, req.sessionId);
  }

  @Get('logout')
  @HttpCode(HttpStatus.OK)
  /** Legacy GET form of logout, kept for the shipped Unity client (P0.2.7.2); new clients POST. */
  async logoutUser(@Req() req: FastifyRequest) {
    return await this.authService.logout(req.user, req.sessionId);
  }
}
