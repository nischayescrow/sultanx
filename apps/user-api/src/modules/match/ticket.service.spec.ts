import { UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  TICKET_EXPIRED,
  TICKET_INVALID,
  TicketService,
} from './ticket.service';
import type { TicketClaims } from './types/match.types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const contract: { $defs: Record<string, any> } = JSON.parse(
  readFileSync(
    join(__dirname, '../../../contract/sultanx-match.v1.schema.json'),
    'utf8',
  ),
);

const SECRET = 'm'.repeat(40);

function service(env: Record<string, string | undefined>): TicketService {
  return new TicketService({
    get: (key: string) => env[key],
    getOrThrow: (key: string) => {
      const value = env[key];
      if (value === undefined) throw new Error(`missing ${key}`);
      return value;
    },
  } as never);
}

const claims: TicketClaims = {
  v: 1,
  ticket_id: '01JAB3Q7Z9K2M4N6P8R0S2T4V6',
  match_id: '6710f0c2a1b2c3d4e5f60718',
  user_id: '66f1a2b3c4d5e6f708192a3b',
  slot: 1,
  mode: 'drift_duel' as TicketClaims['mode'],
  room_kind: 'auto',
  ranked: true,
  progression: true,
  play_session_id: '01JAB3P0000000000000000000',
  issued_at: 1792249200000,
  expires_at: 1792249930000,
  server_time: 1792249200000,
  bot_fill_at: 1792249230000,
  tick_hz: 20,
  batch_max_ticks: 100,
  observe_hz: 2,
  duration_s: 120,
  windows: [],
  config: {
    snapshot_id: 'cfg_7f3a',
    scoring_v: 1,
    rewards_v: 2,
    rank_v: 3,
    physics_v: 1,
  },
};

const errorCode = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(UnauthorizedException);
    return ((err as UnauthorizedException).getResponse() as { code: string })
      .code;
  }
  return undefined;
};

describe('TicketService', () => {
  const tickets = service({ MATCH_TICKET_SECRET: SECRET });

  it('signs a compact HS256 JWS whose payload is exactly the claims', () => {
    const token = tickets.sign(claims);
    const [header, payload, sig] = token.split('.');
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toEqual(
      claims,
    );
    expect(sig).toBe(
      createHmac('sha256', SECRET)
        .update(`${header}.${payload}`)
        .digest('base64url'),
    );
    expect(tickets.verify(token, claims.issued_at)).toEqual(claims);
  });

  it('rejects tampered, foreign-key and malformed tickets (401 TICKET_INVALID)', () => {
    const token = tickets.sign(claims);
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...claims, slot: 0 })).toString(
      'base64url',
    );
    const other = service({ MATCH_TICKET_SECRET: 'x'.repeat(40) });

    expect(errorCode(() => tickets.verify(`${h}.${forged}.${s}`, 0))).toBe(
      TICKET_INVALID,
    );
    expect(errorCode(() => other.verify(token, 0))).toBe(TICKET_INVALID);
    expect(errorCode(() => tickets.verify('a.b', 0))).toBe(TICKET_INVALID);
    expect(errorCode(() => tickets.verify(`${token}x`, 0))).toBe(
      TICKET_INVALID,
    );
  });

  it('expires at expires_at (401 TICKET_EXPIRED)', () => {
    const token = tickets.sign(claims);
    expect(tickets.verify(token, claims.expires_at - 1).ticket_id).toBe(
      claims.ticket_id,
    );
    expect(errorCode(() => tickets.verify(token, claims.expires_at))).toBe(
      TICKET_EXPIRED,
    );
  });

  it('telemetry key = base64 HMAC-SHA256(secret, ticket_id), 32 bytes', () => {
    const key = tickets.telemetryKey(claims.ticket_id);
    expect(Buffer.from(key, 'base64')).toHaveLength(32);
    expect(key).toBe(
      createHmac('sha256', SECRET).update(claims.ticket_id).digest('base64'),
    );
    expect(tickets.telemetryKey('01JAB3Q7Z9K2M4N6P8R0S2T4V7')).not.toBe(key);
  });

  it('without MATCH_TICKET_SECRET derives a key from ACCESS_TOKEN_SECRET', () => {
    const derived = service({ ACCESS_TOKEN_SECRET: 'access-secret' });
    const again = service({ ACCESS_TOKEN_SECRET: 'access-secret' });
    const token = derived.sign(claims);
    expect(again.verify(token, 0)).toEqual(claims);
    expect(errorCode(() => tickets.verify(token, 0))).toBe(TICKET_INVALID);
    expect(() => service({})).toThrow();
  });

  it('claims carry exactly the contract TicketClaims fields', () => {
    const def = contract.$defs.TicketClaims;
    expect(Object.keys(claims).sort()).toEqual(
      Object.keys(def.properties).sort(),
    );
    expect([...def.required].sort()).toEqual(Object.keys(claims).sort());
    expect(Object.keys(claims.config).sort()).toEqual(
      [...def.properties.config.required].sort(),
    );
  });
});
