import { Injectable } from '@nestjs/common';
import { JsonWebTokenError, JwtService, TokenExpiredError } from '@nestjs/jwt';
import { TokenPayloadType } from './types/auth.type';

@Injectable()
export class TokenService {
  constructor(private readonly jwtService: JwtService) {}

  async signAccessToken(payload: TokenPayloadType): Promise<string> {
    return await this.jwtService.signAsync(payload, {
      secret: process.env.ACCESS_TOKEN_SECRET,
      expiresIn: (process.env.ACCESS_EXPIRES_AT_MS ??
        process.env.ACCESS_EXPIRES_AT)! as any,
    });
  }

  async signRefreshToken(payload: TokenPayloadType): Promise<string> {
    return await this.jwtService.signAsync(payload, {
      secret: process.env.REFRESH_TOKEN_SECRET,
      expiresIn: (process.env.REFRESH_EXPIRES_AT_MS ??
        process.env.REFRESH_EXPIRES_AT)! as any,
    });
  }

  async verifyAccessToken(token: string): Promise<TokenPayloadType | null> {
    try {
      return await this.jwtService.verifyAsync(token, {
        secret: process.env.ACCESS_TOKEN_SECRET,
      });
    } catch (error) {
      if (
        error instanceof TokenExpiredError ||
        error instanceof JsonWebTokenError
      ) {
        return null;
      }
      
      throw error;
    }
  }

  async verifyRefreshToken(token: string): Promise<TokenPayloadType | null> {
    try {
      return await this.jwtService.verifyAsync(token, {
        secret: process.env.REFRESH_TOKEN_SECRET,
      });
    } catch (error) {
      if (
        error instanceof TokenExpiredError ||
        error instanceof JsonWebTokenError
      ) {
        return null;
      }
      throw error;
    }
  }
}
