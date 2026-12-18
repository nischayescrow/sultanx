import { UnauthorizedException } from '@nestjs/common';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { SESSION_REPLACED } from './session-codes';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserAccStatus, UserLiveStatus } from '../user/schemas/user.schema';

const PLAIN = 'No active session, please login again!';
const sha = (token: string) => createHash('sha256').update(token).digest('hex');

/** One account over an in-memory `sessions:{id}` hash (Redis returns every field as a string). */
function setup(stored: Record<string, string> = {}) {
  const hash: Record<string, string> = { ...stored };
  const write = (fields: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(fields)) {
      hash[k] = v instanceof Date ? v.toISOString() : String(v);
    }
  };
  const clear = () => {
    for (const k of Object.keys(hash)) delete hash[k];
  };
  const redisService = {
    hgetall: jest.fn(async () => ({ ...hash })),
    hset: jest.fn(async (_key: string, fields: Record<string, unknown>) =>
      write(fields),
    ),
    hsetIfField: jest.fn(
      async (
        _key: string,
        field: string,
        expected: string,
        fields: Record<string, unknown>,
      ) => {
        if (hash[field] !== expected) return false;
        write(fields);
        return true;
      },
    ),
    pexpire: jest.fn(async () => undefined),
    del: jest.fn(async () => clear()),
    delIfField: jest.fn(
      async (_key: string, field: string, expected: string) => {
        if (hash[field] !== expected) return false;
        clear();
        return true;
      },
    ),
    tryLock: jest.fn(async () => true),
    unlock: jest.fn(async () => undefined),
  };
  /** Tokens are readable in the tests: "<kind>.<session_id>.<n>". */
  let n = 0;
  const decode = async (token: string) => ({
    user_id: 'u1',
    session_id: token.split('.')[1],
  });
  const tokenService = {
    signAccessToken: jest.fn(
      async (p: { session_id: string }) => `access.${p.session_id}.${++n}`,
    ),
    signRefreshToken: jest.fn(
      async (p: { session_id: string }) => `refresh.${p.session_id}.${++n}`,
    ),
    verifyRefreshToken: jest.fn(decode),
  };
  const userService = {
    markOnlineIfOffline: jest.fn(async () => true),
    findById: jest.fn(async () => ({})),
    updateById: jest.fn(async () => ({})),
    findAccStatusById: jest.fn(async () => UserAccStatus.ACTIVE),
    findByIdFullDoc: jest.fn(async () => ({
      _id: 'u1',
      accStatus: UserAccStatus.ACTIVE,
    })),
    invalidateProfileCaches: jest.fn(async () => undefined),
  };
  const socketService = {
    endReplacedSession: jest.fn(),
    finalizeLogoutPresence: jest.fn(async () => undefined),
  };
  const providers = {
    findByUserIdAndAuthType: jest.fn(async () => null),
    findByAuthTypeAndAuthId: jest.fn(async () => null),
    create: jest.fn(async () => ({})),
    findActiveByUserId: jest.fn(async () => []),
  };
  const none = {} as never;
  const service = new AuthService(
    userService as never,
    tokenService as never,
    none,
    none,
    none,
    { ...redisService, countAttempt: async () => ({ count: 1 }) } as never,
    socketService as never,
    providers as never,
    { getUserLang: jest.fn(async () => 'en') } as never,
    { getDailyReward: jest.fn(async () => ({})) } as never,
    { findByUserId: jest.fn(async () => ({})) } as never,
    { translateByI18: jest.fn((key: string) => key) } as never,
    none,
    none,
  );
  return { service, hash, redisService, socketService, userService };
}

async function bodyOf(p: Promise<unknown>): Promise<unknown> {
  const err = await p.then(
    () => {
      throw new Error('expected a refusal');
    },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(UnauthorizedException);
  return (err as UnauthorizedException).getResponse();
}

const active = (session_id: string, inMs = 60_000) => ({
  session_id,
  user_id: 'u1',
  status: '1',
  expiresAt: new Date(Date.now() + inMs).toISOString(),
});

describe('Authentication #26: one active session per account', () => {
  describe('isSessionReplaced / noActiveSession', () => {
    it('another ACTIVE session is stored → SESSION_REPLACED, same status and message', async () => {
      const { service } = setup(active('phone-2'));
      await expect(service.isSessionReplaced('phone-1', 'u1')).resolves.toBe(
        true,
      );
      const err = await service.noActiveSession('phone-1', 'u1');
      expect(err.getStatus()).toBe(401);
      expect(err.getResponse()).toEqual({
        statusCode: 401,
        error: 'Unauthorized',
        code: SESSION_REPLACED,
        message: PLAIN,
      });
    });

    it.each([
      ['no stored session (signed out, revoked, deleted)', {}],
      ['the language mirror alone (no session_id)', { lang: 'en' }],
      ['the other session has expired', active('phone-2', -1)],
      [
        'the other session has no readable expiry',
        { ...active('phone-2'), expiresAt: 'not-a-date' },
      ],
      [
        'the other session is not ACTIVE',
        { ...active('phone-2'), status: '0' },
      ],
      ['the same session', active('phone-1')],
    ])('%s → the plain 401 as before', async (_label, stored) => {
      const { service } = setup(stored);
      await expect(service.isSessionReplaced('phone-1', 'u1')).resolves.toBe(
        false,
      );
      const err = await service.noActiveSession('phone-1', 'u1');
      expect(err.getResponse()).toEqual({
        statusCode: 401,
        error: 'Unauthorized',
        message: PLAIN,
      });
    });

    it('a Redis error reads as not replaced (plain 401, never a 500)', async () => {
      const { service, redisService } = setup();
      redisService.hgetall.mockRejectedValueOnce(new Error('redis down'));
      await expect(service.isSessionReplaced('phone-1', 'u1')).resolves.toBe(
        false,
      );
    });
  });

  describe('sign-in', () => {
    it('ends the session that was active: its sockets are told after the new one is stored', async () => {
      const { service, hash, socketService } = setup(active('phone-1'));
      let storedWhenTold: string | undefined;
      socketService.endReplacedSession.mockImplementation(() => {
        storedWhenTold = hash.session_id;
      });

      const s = await service.createSession('u1');

      expect(socketService.endReplacedSession).toHaveBeenCalledTimes(1);
      expect(socketService.endReplacedSession).toHaveBeenCalledWith('phone-1');
      expect(storedWhenTold).toBe(s.session_id);
    });

    it.each([
      ['first sign-in', {}],
      ['after the session expired', active('phone-1', -1)],
      ['after a sign-out (language mirror left)', { lang: 'en' }],
    ])('%s: nobody is told', async (_label, stored) => {
      const { service, socketService } = setup(stored);
      await service.createSession('u1');
      expect(socketService.endReplacedSession).not.toHaveBeenCalled();
    });

    it('linking a provider (guest → Google) keeps the session: no new one, nobody told', async () => {
      const { service, hash, redisService, socketService } = setup(
        active('phone-1'),
      );
      jest
        .spyOn(
          service as unknown as { getUserDataGoogle: () => Promise<unknown> },
          'getUserDataGoogle',
        )
        .mockResolvedValue({ sub: 'google-sub-1' });

      await service.linkAuthProvider('u1', {
        authType: AuthType.GOOGLE,
        auth_code: 'code',
      } as never);

      expect(redisService.hset).not.toHaveBeenCalled();
      expect(socketService.endReplacedSession).not.toHaveBeenCalled();
      expect(hash.session_id).toBe('phone-1');
      await expect(
        service.verifySession('phone-1', 'u1'),
      ).resolves.toMatchObject({ session_id: 'phone-1' });
    });
  });

  describe('sign-out', () => {
    it('ends its own session: offline, presence torn down, no second delete', async () => {
      const { service, hash, redisService, socketService, userService } =
        setup();
      const s = await service.createSession('u1');

      await expect(service.logout('u1', s.session_id)).resolves.toEqual({
        message: 'common.LogoutSuccessfully',
      });

      expect(hash).toEqual({});
      expect(userService.updateById).toHaveBeenCalledWith('u1', {
        liveStatus: UserLiveStatus.OFFLINE,
      });
      expect(socketService.finalizeLogoutPresence).toHaveBeenCalledWith('u1');
      // an unconditional delete could hit a session stored in the meantime
      expect(redisService.del).not.toHaveBeenCalled();
    });

    it('the account was taken over in the meantime: same answer, the new session, presence and socket stay', async () => {
      const { service, hash, socketService, userService } = setup();
      const first = await service.createSession('u1');
      const second = await service.createSession('u1');

      await expect(service.logout('u1', first.session_id)).resolves.toEqual({
        message: 'common.LogoutSuccessfully',
      });

      expect(hash.session_id).toBe(second.session_id);
      expect(userService.updateById).not.toHaveBeenCalled();
      expect(socketService.finalizeLogoutPresence).not.toHaveBeenCalled();
      await expect(
        service.refreshToken(second.refresh_token),
      ).resolves.toMatchObject({ access_token: expect.any(String) });
    });

    it('a sign-in right after the sign-out ended its session is not deleted by the rest of the sign-out', async () => {
      const { service, hash, socketService } = setup();
      const first = await service.createSession('u1');
      let second!: Awaited<ReturnType<AuthService['createSession']>>;
      socketService.finalizeLogoutPresence.mockImplementationOnce(async () => {
        second = await service.createSession('u1');
      });

      await service.logout('u1', first.session_id);

      expect(hash.session_id).toBe(second.session_id);
    });
  });

  describe('refresh', () => {
    beforeEach(() =>
      jest.spyOn(console, 'warn').mockImplementation(() => undefined),
    );
    afterEach(() => jest.restoreAllMocks());

    it('the first device gets the code, the second refreshes', async () => {
      const { service } = setup();
      const first = await service.createSession('u1');
      const second = await service.createSession('u1');

      await expect(
        bodyOf(service.refreshToken(first.refresh_token)),
      ).resolves.toMatchObject({ code: SESSION_REPLACED, message: PLAIN });
      await expect(
        service.refreshToken(second.refresh_token),
      ).resolves.toMatchObject({ access_token: expect.any(String) });
    });

    it('a stale token of the SAME session never gets the code (BF49 TC-219 grace window and after)', async () => {
      const { service, hash } = setup();
      const s = await service.createSession('u1');
      await service.refreshToken(s.refresh_token);

      // inside the grace window the previous token still rotates
      await expect(
        service.refreshToken(s.refresh_token),
      ).resolves.toMatchObject({ access_token: expect.any(String) });

      // after it: refused as before
      hash.prevHashedToken = sha(s.refresh_token);
      hash.rotatedAt = String(Date.now() - service.REFRESH_REUSE_GRACE_MS - 1);
      const body = await bodyOf(service.refreshToken(s.refresh_token));
      expect(body).toMatchObject({ message: 'Invalid refresh token!' });
      expect(body).not.toHaveProperty('code');
    });

    it('a sign-in on the second device lands while the first one refreshes: the new session stays whole', async () => {
      const { service, hash, userService } = setup();
      const first = await service.createSession('u1');
      let second!: Awaited<ReturnType<AuthService['createSession']>>;
      // after the session check, before the new token is stored
      userService.findAccStatusById.mockImplementationOnce(async () => {
        second = await service.createSession('u1');
        return UserAccStatus.ACTIVE;
      });

      await expect(
        bodyOf(service.refreshToken(first.refresh_token)),
      ).resolves.toMatchObject({ code: SESSION_REPLACED, message: PLAIN });

      expect(hash).toMatchObject({
        session_id: second.session_id,
        hashedToken: sha(second.refresh_token),
        prevHashedToken: '',
      });
      await expect(
        service.refreshToken(second.refresh_token),
      ).resolves.toMatchObject({ access_token: expect.any(String) });
    });

    it('a sign-out lands while the device refreshes: the plain 401, no session comes back', async () => {
      const { service, hash, userService } = setup();
      const s = await service.createSession('u1');
      userService.findAccStatusById.mockImplementationOnce(async () => {
        await service.revokeSession('u1');
        return UserAccStatus.ACTIVE;
      });

      const body = await bodyOf(service.refreshToken(s.refresh_token));
      expect(body).toMatchObject({ message: PLAIN });
      expect(body).not.toHaveProperty('code');
      expect(hash).toEqual({});
    });

    it('signed out, then an old refresh token: the plain 401', async () => {
      const { service } = setup();
      const s = await service.createSession('u1');
      await service.revokeSession('u1');
      const body = await bodyOf(service.refreshToken(s.refresh_token));
      expect(body).toMatchObject({ message: PLAIN });
      expect(body).not.toHaveProperty('code');
    });

    it('an expired session of the same device: the plain 401', async () => {
      const { service, hash } = setup();
      const s = await service.createSession('u1');
      hash.expiresAt = new Date(Date.now() - 1).toISOString();
      const body = await bodyOf(service.refreshToken(s.refresh_token));
      expect(body).not.toHaveProperty('code');
    });
  });
});
