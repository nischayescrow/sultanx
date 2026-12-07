import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { TicketClaims } from './types/match.types';

const HEADER = { alg: 'HS256', typ: 'JWT' } as const;
const HEADER_B64 = b64url(Buffer.from(JSON.stringify(HEADER)));

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

export const TICKET_INVALID = 'TICKET_INVALID';
export const TICKET_EXPIRED = 'TICKET_EXPIRED';

/**
 * Match tickets (P1 plan §2.1): compact JWS HS256 over the contract
 * `TicketClaims`, signed with env `MATCH_TICKET_SECRET`. The telemetry key is
 * HMAC-SHA256(secret, ticket_id), so it is derived on demand, never stored.
 */
@Injectable()
export class TicketService {
  private readonly logger = new Logger(TicketService.name);
  private readonly secret: Buffer;

  constructor(config: ConfigService) {
    const own = config.get<string>('MATCH_TICKET_SECRET');
    if (own) {
      this.secret = Buffer.from(own, 'utf8');
    } else {
      // Domain-separated key from the access-token secret, so a deploy
      // without MATCH_TICKET_SECRET still has a server-only key.
      this.logger.warn(
        'MATCH_TICKET_SECRET is not set; deriving the match key from ACCESS_TOKEN_SECRET',
      );
      this.secret = createHmac(
        'sha256',
        config.getOrThrow<string>('ACCESS_TOKEN_SECRET'),
      )
        .update('sultanx:match-ticket:v1')
        .digest();
    }
  }

  sign(claims: TicketClaims): string {
    const payload = b64url(Buffer.from(JSON.stringify(claims)));
    return `${HEADER_B64}.${payload}.${this.mac(`${HEADER_B64}.${payload}`)}`;
  }

  /** Verified claims; 401 when malformed, tampered or past `expires_at`. */
  verify(token: string, nowMs: number): TicketClaims {
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== HEADER_B64) {
      throw invalid();
    }
    const expected = Buffer.from(this.mac(`${parts[0]}.${parts[1]}`));
    const given = Buffer.from(parts[2]);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw invalid();
    }
    let claims: TicketClaims;
    try {
      claims = JSON.parse(
        Buffer.from(parts[1], 'base64url').toString('utf8'),
      ) as TicketClaims;
    } catch {
      throw invalid();
    }
    if (
      claims?.v !== 1 ||
      typeof claims.ticket_id !== 'string' ||
      typeof claims.match_id !== 'string' ||
      typeof claims.user_id !== 'string' ||
      typeof claims.expires_at !== 'number'
    ) {
      throw invalid();
    }
    if (claims.expires_at <= nowMs) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: TICKET_EXPIRED,
        message: 'Match ticket expired',
      });
    }
    return claims;
  }

  /** base64 32-byte key for batch signatures (contract `telemetry_key`). */
  telemetryKey(ticketId: string): string {
    return createHmac('sha256', this.secret).update(ticketId).digest('base64');
  }

  private mac(input: string): string {
    return b64url(createHmac('sha256', this.secret).update(input).digest());
  }
}

function invalid(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    code: TICKET_INVALID,
    message: 'Invalid match ticket',
  });
}
