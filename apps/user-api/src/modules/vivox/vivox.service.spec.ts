import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '@/modules/redis/redis.service';
import { UserService } from '@/modules/user/user.service';
import { VIVOX_ERRORS, VIVOX_VXI_KEY, VivoxService } from './vivox.service';
import { signVivoxToken } from './vivox-token';

const KEY = 'example-key-not-real';
const ISS = 'example-issuer';
const DOMAIN = 'example.vivox.com';
const USER = '6686905870aaaaaaaaaaaaaa';
const PLAYER = '1234567890';
const FROM = `sip:.${ISS}.${PLAYER}.@${DOMAIN}`;
const ch = (name: string, type = 'g') =>
  `sip:confctl-${type}-${ISS}.${name}@${DOMAIN}`;

function setup(env: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    VIVOX_ISSUER: ISS,
    VIVOX_DOMAIN: DOMAIN,
    VIVOX_TOKEN_KEY: KEY,
    ...env,
  };
  const config = {
    get: jest.fn((k: string) => values[k]),
  } as unknown as ConfigService;
  const users = {
    getPlayerIdByUserId: jest.fn().mockResolvedValue(PLAYER),
  } as unknown as UserService;
  let n = 0;
  const redis = {
    incr: jest.fn(() => Promise.resolve(++n)),
  } as unknown as RedisService;
  return { svc: new VivoxService(config, users, redis), users, redis };
}

async function failure(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    const h = e as HttpException;
    return { status: h.getStatus(), body: h.getResponse() as { code: string } };
  }
  throw new Error('expected an error');
}

describe('VivoxService.token', () => {
  const NOW_MS = 1_800_000_000_000;
  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW_MS));
  afterEach(() => jest.restoreAllMocks());

  it('login: a token for the caller, exp = now + ttl, vxi from Redis', async () => {
    const { svc, users, redis } = setup();
    const res = await svc.token(USER, { action: 'login', from: FROM, ttl: 90 });
    expect(users.getPlayerIdByUserId).toHaveBeenCalledWith(USER);
    expect(redis.incr).toHaveBeenCalledWith(VIVOX_VXI_KEY);
    expect(res.data.expires_at).toBe(1_800_000_090);
    expect(res.data.token).toBe(
      signVivoxToken(KEY, {
        iss: ISS,
        exp: 1_800_000_090,
        vxa: 'login',
        vxi: 1,
        f: FROM,
      }),
    );
  });

  it('join global-chat: `t` is the channel URI as sent', async () => {
    const { svc } = setup();
    const res = await svc.token(USER, {
      action: 'join',
      from: FROM,
      channel: ch('global-chat'),
      ttl: 90,
    });
    const payload = JSON.parse(
      Buffer.from(res.data.token.split('.')[1], 'base64url').toString(),
    );
    expect(payload).toEqual({
      iss: ISS,
      exp: 1_800_000_090,
      vxa: 'join',
      vxi: 1,
      f: FROM,
      t: ch('global-chat'),
    });
  });

  it.each(['match-Room_42', 'privatematch-6b1bc19dd1a2fa510435b04d'])(
    'join %s (v1: any room id, logged)',
    async (name) => {
      const { svc } = setup();
      await expect(
        svc.token(USER, { action: 'join', from: FROM, channel: ch(name) }),
      ).resolves.toBeDefined();
    },
  );

  it('ttl is clamped (3600 → 300; missing → 90)', async () => {
    const { svc } = setup();
    expect(
      (await svc.token(USER, { action: 'login', from: FROM, ttl: 3600 })).data
        .expires_at,
    ).toBe(1_800_000_300);
    expect(
      (await svc.token(USER, { action: 'login', from: FROM })).data.expires_at,
    ).toBe(1_800_000_090);
  });

  it.each([
    ['VIVOX_ISSUER', { VIVOX_ISSUER: undefined }],
    ['VIVOX_DOMAIN', { VIVOX_DOMAIN: '  ' }],
    ['VIVOX_TOKEN_KEY', { VIVOX_TOKEN_KEY: '' }],
  ])('503 NOT_CONFIGURED without %s', async (_, env) => {
    const { svc, redis } = setup(env);
    const f = await failure(svc.token(USER, { action: 'login', from: FROM }));
    expect(f.status).toBe(503);
    expect(f.body.code).toBe(VIVOX_ERRORS.NOT_CONFIGURED);
    expect(redis.incr).not.toHaveBeenCalled();
  });

  it.each([
    ['no action', { from: FROM }],
    ['unknown action', { action: 'LOGIN', from: FROM }],
    ['no from', { action: 'login' }],
    ['join without channel', { action: 'join', from: FROM }],
  ])('400 BAD_REQUEST: %s', async (_, body) => {
    const { svc } = setup();
    const f = await failure(svc.token(USER, body));
    expect(f.status).toBe(400);
    expect(f.body.code).toBe(VIVOX_ERRORS.BAD_REQUEST);
  });

  it.each(['mute', 'kick', 'trxn'])('403 ACTION_FORBIDDEN: %s', async (a) => {
    const { svc } = setup();
    const f = await failure(
      svc.token(USER, {
        action: a,
        from: FROM,
        channel: ch('global-chat'),
        target: FROM,
      }),
    );
    expect(f.status).toBe(403);
    expect(f.body.code).toBe(VIVOX_ERRORS.ACTION_FORBIDDEN);
  });

  it.each([
    ['another player', `sip:.${ISS}.9999999999.@${DOMAIN}`],
    ['another issuer', `sip:.other.${PLAYER}.@${DOMAIN}`],
    ['another domain', `sip:.${ISS}.${PLAYER}.@evil.vivox.com`],
    ['the Mongo _id instead of the playerId', `sip:.${ISS}.${USER}.@${DOMAIN}`],
  ])('403 FROM_MISMATCH: %s', async (_, from) => {
    const { svc, redis } = setup();
    const f = await failure(svc.token(USER, { action: 'login', from }));
    expect(f.status).toBe(403);
    expect(f.body.code).toBe(VIVOX_ERRORS.FROM_MISMATCH);
    expect(redis.incr).not.toHaveBeenCalled();
  });

  it('403 FROM_MISMATCH when the user is gone', async () => {
    const { svc, users } = setup();
    (users.getPlayerIdByUserId as jest.Mock).mockResolvedValue(null);
    const f = await failure(svc.token(USER, { action: 'login', from: FROM }));
    expect(f.body.code).toBe(VIVOX_ERRORS.FROM_MISMATCH);
  });

  it.each([
    ['an unknown name', ch('admin')],
    ['an echo channel', ch('global-chat', 'e')],
    ['a positional channel', ch('match-1', 'd')],
    ['another issuer', `sip:confctl-g-other.global-chat@${DOMAIN}`],
    ['a user URI', FROM],
  ])('403 CHANNEL_FORBIDDEN: %s', async (_, channel) => {
    const { svc, redis } = setup();
    const f = await failure(
      svc.token(USER, { action: 'join', from: FROM, channel }),
    );
    expect(f.status).toBe(403);
    expect(f.body.code).toBe(VIVOX_ERRORS.CHANNEL_FORBIDDEN);
    expect(redis.incr).not.toHaveBeenCalled();
  });

  it('never puts the key in the response', async () => {
    const { svc } = setup();
    const res = await svc.token(USER, { action: 'login', from: FROM });
    expect(JSON.stringify(res)).not.toContain(KEY);
  });
});
