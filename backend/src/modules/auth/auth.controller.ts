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
import { AuthService } from './auth.service';
import type { Request } from 'express';
import { GuestLoginDto } from './dto/guestLogin.dto';
import { LinkAuthProviderDto } from './dto/linkAuthProvider.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // @Post('signup/email')
  // @HttpCode(HttpStatus.CREATED)
  // async signupWithEmail(@Body() emailSignupDto: EmailSignupDto) {
  //   return this.authService.singupWithEmail(emailSignupDto);
  // }

  // @Get('login/google')
  // @HttpCode(HttpStatus.OK)
  // async loginWithGoogle(@Req() req: Request) {
  //   const authorization = req.headers.authorization;
  //   const authCode = authorization?.split(' ')[1];

  //   console.log('GoogleauthCode: ', authCode);

  //   if (
  //     !authorization ||
  //     authorization?.split(' ')[0] !== 'Bearer' ||
  //     !authCode
  //   ) {
  //     throw new UnauthorizedException();
  //   }

  //   const loginRes = await this.authService.loginWithGoogle(authCode);

  //   if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
  //     throw new InternalServerErrorException('Failed to login!');
  //   }

  //   return loginRes;
  // }

  @Post('login/google')
  @HttpCode(HttpStatus.OK)
  async loginWithEmail(@Body() googleLoginDto: { access_token: string }) {
    console.log('googleLoginDto: ', googleLoginDto);

    const loginRes = await this.authService.loginWithGoogle(
      googleLoginDto.access_token,
    );

    if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login!');
    }

    return loginRes;
  }

  // @Post('login/email')
  // @HttpCode(HttpStatus.OK)
  // async loginWithEmail(@Body() emailLoginDto: EmailLoginDto) {
  //   const loginRes = await this.authService.loginWithEmail(emailLoginDto);

  //   // console.log('loginRes: ', loginRes);

  //   if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
  //     throw new InternalServerErrorException('Failed to login!');
  //   }

  //   return loginRes;
  // }

  // @Post('login/facebook')
  // @HttpCode(HttpStatus.OK)
  // async loginWithFacebook(@Req() req: Request) {
  //   const authorization = req.headers.authorization;
  //   const access_token = authorization?.split(' ')[1];

  //   if (!access_token) {
  //     throw new UnauthorizedException('Unauthorized request!');
  //   }

  //   const loginRes = await this.authService.loginWithFacebook(access_token);

  //   if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
  //     throw new InternalServerErrorException('Failed to login with facebook!');
  //   }

  //   return loginRes;
  // }

  @Post('login/guest')
  @HttpCode(HttpStatus.OK)
  async loginAsGuest(@Body() guestLoginDto: GuestLoginDto) {
    const loginRes = await this.authService.loginAsGuest(guestLoginDto);

    if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login!');
    }

    return loginRes;
  }

  @Post('link/provider')
  @HttpCode(HttpStatus.OK)
  async linkAuthProvider(@Body() linkAuthProviderDto: LinkAuthProviderDto) {
    return this.authService.linkAuthProvider(linkAuthProviderDto);
  }

  @Get('refresh')
  @HttpCode(HttpStatus.OK)
  async refreshToken(@Req() req: Request) {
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

  @Get('logout')
  @HttpCode(HttpStatus.OK)
  async logoutUser(@Req() req: Request) {
    return await this.authService.logout(req.user);
  }
}
