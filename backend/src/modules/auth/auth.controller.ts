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
import type { FastifyRequest } from 'fastify';
import {
  AppleLoginDto,
  FacebookLoginDto,
  GoogleLoginDto,
  GuestLoginDto,
} from './dto/guestLogin.dto';
import {
  LinkAuthProviderDto,
  UnlinkAuthProviderDto,
} from './dto/linkAuthProvider.dto';
import { Public } from '@/common/decorators/public.decorator';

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
  // async loginWithGoogle(@Req() req: FastifyRequest) {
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

  @Public()
  @Post('login/google')
  @HttpCode(HttpStatus.OK)
  async loginWithGoogle(@Body() googleLoginDto: GoogleLoginDto) {
    console.log('googleLoginDto: ', googleLoginDto);

    const loginRes = await this.authService.loginWithGoogle(googleLoginDto);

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

  @Public()
  @Post('login/facebook')
  @HttpCode(HttpStatus.OK)
  async loginWithFacebook(@Body() facebookLoginDto: FacebookLoginDto) {
    console.log('facebookLoginDto: ', facebookLoginDto);

    const loginRes = await this.authService.loginWithFacebook(facebookLoginDto);

    if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login with facebook!');
    }

    return loginRes;
  }

  @Public()
  @Post('login/apple')
  @HttpCode(HttpStatus.OK)
  async loginWithApple(@Body() appleLoginDto: AppleLoginDto) {
    console.log('appleLoginDto: ', appleLoginDto);

    const loginRes = await this.authService.loginWithApple(appleLoginDto);

    if (!loginRes || !loginRes.access_token || !loginRes.refresh_token) {
      throw new InternalServerErrorException('Failed to login with apple!');
    }

    return loginRes;
  }

  @Public()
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
  async linkAuthProvider(
    @Body() linkAuthProviderDto: LinkAuthProviderDto,
    @Req() req: FastifyRequest,
  ) {
    const userId = req.user;

    return this.authService.linkAuthProvider(userId, linkAuthProviderDto);
  }

  @Post('unlink/provider')
  @HttpCode(HttpStatus.OK)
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
  @Get('refresh')
  @HttpCode(HttpStatus.OK)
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

  @Get('logout')
  @HttpCode(HttpStatus.OK)
  async logoutUser(@Req() req: FastifyRequest) {
    return await this.authService.logout(req.user);
  }
}
