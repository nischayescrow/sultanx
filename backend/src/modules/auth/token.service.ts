import { Injectable } from '@nestjs/common';
import { JsonWebTokenError, JwtService, TokenExpiredError } from '@nestjs/jwt';
import { TokenPayloadType } from './types/auth.type';

@Injectable()
export class TokenService {
  constructor(private readonly jwtService: JwtService) {}

  async signAccessToken(payload: TokenPayloadType): Promise<string> {
    const access_token = await this.jwtService.signAsync(payload, {
      secret: process.env.ACCESS_TOKEN_SECRET,
      expiresIn: process.env.ACCESS_EXPIRES_AT_MS! as any,
    });

    return access_token;
  }

  async signRefreshToken(payload: TokenPayloadType): Promise<string> {
    const refresh_token = await this.jwtService.signAsync(payload, {
      secret: process.env.REFRESH_TOKEN_SECRET,
      expiresIn: process.env.REFRESH_EXPIRES_AT_MS! as any,
    });

    return refresh_token;
  }

  async verifyAccessToken(token: string): Promise<TokenPayloadType | null> {
    try {
      const access_token_decoded = await this.jwtService.verifyAsync(token, {
        secret: process.env.ACCESS_TOKEN_SECRET,
      });

      return access_token_decoded;
    } catch (error) {
      if (this.isExpectedJwtError(error)) {
        return null;
      }
      throw error;
    }
  }

  async verifyRefreshToken(token: string): Promise<TokenPayloadType | null> {
    try {
      const refresh_token_decoded = await this.jwtService.verifyAsync(token, {
        secret: process.env.REFRESH_TOKEN_SECRET,
      });

      return refresh_token_decoded;
    } catch (error) {
      if (this.isExpectedJwtError(error)) {
        return null;
      }
      throw error;
    }
  }

  private isExpectedJwtError(error: unknown): boolean {
    if (
      error instanceof TokenExpiredError ||
      error instanceof JsonWebTokenError
    ) {
      return true;
    }

    const name =
      typeof error === 'object' && error !== null && 'name' in error
        ? String((error as { name: unknown }).name)
        : '';

    return (
      name === 'TokenExpiredError' ||
      name === 'JsonWebTokenError' ||
      name === 'NotBeforeError'
    );
  }
}
