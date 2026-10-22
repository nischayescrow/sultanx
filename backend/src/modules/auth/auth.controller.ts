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
  Res,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import type { CookieOptions, Request, Response } from 'express';
import { EmailLoginDto } from './dto/emailLogin.dto';
import { NewPasswordDto } from './dto/newPassword.dto';
import type { LoginUserRes } from './types/auth.type';
import { EmailSignupDto } from './dto/emailSignup.dto';
import { AnyStaff, PublicRoute } from '@/common/access/access.decorators';
import { grantsFor } from '@/common/access/permissions';

@AnyStaff()
@Controller('admin/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('verify/me')
  @HttpCode(HttpStatus.OK)
  verifyMe(@Req() req: Request) {
    return {
      ok: true,
      role: req.staffRole,
      grants: grantsFor(req.staffRole),
    };
  }

  @PublicRoute()
  @Post('signup/email')
  @HttpCode(HttpStatus.CREATED)
  async signupWithEmail(
    @Req() req: Request,
    @Body() emailSignupDto: EmailSignupDto,
  ) {
    await this.authService.assertCanSignup(req.headers.authorization);
    return this.authService.signupWithEmail(emailSignupDto);
  }

  /**
   * ADM-01: username + password. Returns a session, or the new-password step
   * after an ADM-47 reset (`password_change` + challenge).
   */
  @PublicRoute()
  @Post('login/email')
  @HttpCode(HttpStatus.OK)
  async loginWithEmail(
    @Body() emailLoginDto: EmailLoginDto,
    @Res() res: Response,
  ) {
    const loginRes = await this.authService.loginWithEmail(emailLoginDto);
    if ('password_change' in loginRes) return res.json(loginRes);
    return this.sendSession(res, loginRes);
  }

  /** Sets the person's own password after a reset, then signs in. */
  @PublicRoute()
  @Post('login/password')
  @HttpCode(HttpStatus.OK)
  async loginWithNewPassword(
    @Body() dto: NewPasswordDto,
    @Res() res: Response,
  ) {
    const loginRes = await this.authService.changePassword(
      dto.challenge,
      dto.newPassword,
    );
    return this.sendSession(res, loginRes);
  }

  private sendSession(res: Response, loginRes: LoginUserRes) {
    if (!loginRes?.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login!');
    }

    this.setRefreshTokenCookie(res, loginRes.refresh_token);

    return res.json({
      message: loginRes.message,
      access_token: loginRes.access_token,
      data: loginRes.data,
    });
  }

  @PublicRoute()
  @Get('refresh')
  @HttpCode(HttpStatus.OK)
  async refreshToken(@Req() req: Request, @Res() res: Response) {
    const refresh_token = req.cookies['refresh_token'];

    if (!refresh_token) {
      throw new UnauthorizedException();
    }

    const refreshRes = await this.authService.refreshToken(refresh_token);

    if (!refreshRes?.access_token || !refreshRes.refresh_token) {
      throw new InternalServerErrorException('Failed to refresh!');
    }

    this.setRefreshTokenCookie(res, refreshRes.refresh_token);

    return res.json({
      message: refreshRes.message,
      access_token: refreshRes.access_token,
      data: refreshRes.data,
    });
  }

  @Get('logout')
  @HttpCode(HttpStatus.OK)
  async logoutUser(@Req() req: Request, @Res() res: Response) {
    if (!req.user) {
      throw new UnauthorizedException('Session expired, Please login again!');
    }

    const logoutRes = await this.authService.logout(req.user);

    this.clearRefreshTokenCookie(res);

    return res.json({
      message: logoutRes.message,
    });
  }

  private getRefreshTokenCookieOptions(): CookieOptions {
    const refreshTokenExpires = new Date(
      Date.now() + this.authService.getRefreshTokenTtlMs(),
    );

    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'strict',
      path: '/',
      expires: refreshTokenExpires,
    };
  }

  private setRefreshTokenCookie(res: Response, refreshToken: string): void {
    res.cookie(
      'refresh_token',
      refreshToken,
      this.getRefreshTokenCookieOptions(),
    );
  }

  private clearRefreshTokenCookie(res: Response): void {
    res.cookie('refresh_token', '', {
      ...this.getRefreshTokenCookieOptions(),
      maxAge: 0,
    });
  }
}
