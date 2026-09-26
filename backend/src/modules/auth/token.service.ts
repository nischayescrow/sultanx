import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { JsonWebTokenError, JwtService, TokenExpiredError } from '@nestjs/jwt';
import { TokenPayloadType } from './types/auth.type';

@Injectable()
export class TokenService {
  constructor(private readonly jwtService: JwtService) {}

  /** Issues a short-lived access JWT bound to session_id and user_id. */
  async signAccessToken(payload: TokenPayloadType): Promise<string> {
    const access_token = await this.jwtService.signAsync(payload, {
      secret: process.env.ACCESS_TOKEN_SECRET,
      expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN! as any,
    });

    return access_token;
  }

  /**
   * Issues a refresh JWT using a separate secret and longer expiry.
   * Always embeds a fresh `jti` so rotation produces a new token/hash even
   * when signed in the same second with the same session/user claims.
   */
  async signRefreshToken(payload: TokenPayloadType): Promise<string> {
    const refresh_token = await this.jwtService.signAsync(
      { ...payload, jti: randomUUID() },
      {
        secret: process.env.REFRESH_TOKEN_SECRET,
        expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN! as any,
      },
    );

    return refresh_token;
  }

  /** Verifies access JWT; returns null on expiry/signature errors (not unexpected throws). */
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

  /** Verifies refresh JWT; returns null on expiry/signature errors (not unexpected throws). */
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

  /** Distinguishes normal JWT failures from config/network errors during verify. */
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
