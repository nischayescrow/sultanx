import {
  BadRequestException,
  ImATeapotException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { ACCOUNT_NOT_ACTIVE, AuthService } from './auth.service';
import { CHAT_FILTER_DEFAULTS } from '@/modules/config/keys/chat-filter.schema';
import { cleanProviderName, firstProviderName } from './username.util';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserAccStatus } from '../user/schemas/user.schema';

/** Sentinel thrown by `userService.create` so a sign-up stops right after naming. */
class StopAfterCreate extends ImATeapotException {}

function setup(taken: Iterable<string> = []) {
  const takenNames = new Set(taken);
  const checked: string[] = [];
  const userService = {
    isUsernameTaken: jest.fn(async (name: string) => {
      checked.push(name);
      return takenNames.has(name);
    }),
    create: jest.fn(async () => {
      throw new StopAfterCreate();
    }),
    findByIdFullDoc: jest.fn(async () => ({
      _id: 'u1',
      accStatus: UserAccStatus.BLOCKED,
    })),
  };
  const userAuthProviderService = {
    findByAuthTypeAndAuthId: jest.fn(async () => null as unknown),
  };
  const none = {} as never;
  // M13: no suspension on file, so a blocked account gets the plain refusal.
  const suspensions = { signInRefusal: jest.fn(async () => null) };
  // Chat System #9: the strong-word list the sign-up name is checked against.
  const config = {
    get: jest.fn(async (key: string) => {
      if (key !== 'chat_filter') throw new Error(`unexpected key ${key}`);
      return CHAT_FILTER_DEFAULTS;
    }),
  };
  const service = new AuthService(
    userService as never,
    none,
    none,
    none,
    none,
    none,
    none,
    userAuthProviderService as never,
    none,
    none,
    none,
    none,
    suspensions as never,
    config as never,
  );
  return {
    service,
    userService,
    userAuthProviderService,
    takenNames,
    checked,
    config,
  };
}

describe('Username from the provider name (AU-R17, gap G-19)', () => {
  it('Google sign-up with given_name "Ali" → "Ali"', async () => {
    const { service } = setup();
    await expect(
      service.generateUniqueUserName(AuthType.GOOGLE, 'Ali'),
    ).resolves.toBe('Ali');
  });

  it('a taken name gets # + 4 digits', async () => {
    const { service } = setup(['Ali']);
    await expect(
      service.generateUniqueUserName(AuthType.GOOGLE, 'Ali'),
    ).resolves.toMatch(/^Ali#\d{4}$/);
  });

  it('never issues a reserved old name, with or without a suffix', async () => {
    // isUsernameTaken also covers the name history (AU-R18).
    const { service, takenNames, checked } = setup(['Ali']);
    const reserveAll = jest.fn(async (name: string) => {
      checked.push(name);
      return takenNames.has(name) || name.startsWith('Ali#');
    });
    (
      service as unknown as { userService: { isUsernameTaken: unknown } }
    ).userService.isUsernameTaken = reserveAll;

    const name = await service.generateUniqueUserName(AuthType.GOOGLE, 'Ali');

    expect(name).toMatch(/^Player#\d{7}$/);
    expect(checked.filter((n) => n.startsWith('Ali#'))).toHaveLength(10);
  });

  it('no provider name → Player# + 7 digits', async () => {
    const { service } = setup();
    for (const missing of [undefined, null, '', '   ', '‏‎']) {
      await expect(
        service.generateUniqueUserName(AuthType.APPLE, missing),
      ).resolves.toMatch(/^Player#\d{7}$/);
    }
  });

  it.each([
    ['English strong word', 'Fuckface'],
    ['look-alike letters', 'sh1thead'],
    ['Arabic strong word', 'شرموط'],
    ['spelled letter by letter', 'f u c k'],
  ])(
    'Chat System #9: a blocked provider name (%s) falls back to Player# + 7 digits',
    async (_label, blocked) => {
      for (const authType of [AuthType.GOOGLE, AuthType.APPLE]) {
        const { service, checked } = setup();
        await expect(
          service.generateUniqueUserName(authType, blocked),
        ).resolves.toMatch(/^Player#\d{7}$/);
        // The blocked name (and a suffixed copy of it) is never offered.
        expect(checked.some((n) => n.startsWith(blocked))).toBe(false);
      }
    },
  );

  it('Chat System #9: a clean provider name that only looks close still passes', async () => {
    for (const name of ['Dickens', 'Cocktail', 'Hancock', 'Classic', 'Ahmed']) {
      const { service } = setup();
      await expect(
        service.generateUniqueUserName(AuthType.GOOGLE, name),
      ).resolves.toBe(name);
    }
  });

  it('Chat System #9: only the provider name is checked, not the # + digits suffix', async () => {
    // Digits read as look-alike letters ("4555" → "ass"), so a suffix is never checked.
    const { service, config } = setup(['Ali']);
    const name = await service.generateUniqueUserName(AuthType.GOOGLE, 'Ali');
    expect(name).toMatch(/^Ali#\d{4}$/);
    expect(config.get).toHaveBeenCalledTimes(1);
  });

  it('guest keeps the generated Guest# name', async () => {
    const { service } = setup();
    await expect(
      service.generateUniqueUserName(AuthType.GUEST, 'Ali'),
    ).resolves.toMatch(/^Guest#\d{7}$/);
  });

  it('cleans and cuts the provider name to 16 characters', () => {
    expect(cleanProviderName('  Abdul   Rahman\n')).toBe('Abdul Rahman');
    expect(cleanProviderName('Maximilian-Alexander')).toBe('Maximilian-Alexa');
    expect(cleanProviderName('‮عبد الرحمن‏')).toBe('عبد الرحمن');
    expect(cleanProviderName('محمد بن عبدالعزيز آل سعود')).toBe(
      'محمد بن عبدالعزي',
    );
    // 16 user-visible characters: the family emoji stays whole.
    expect(cleanProviderName('ABCDEFGHIJKLMNO👨‍👩‍👧')).toBe('ABCDEFGHIJKLMNO👨‍👩‍👧');
    expect(cleanProviderName(42)).toBeNull();
    expect(firstProviderName(undefined, ' ', 'Sara Ahmed')).toBe('Sara Ahmed');
  });

  it('Google uses given_name, else name, when creating the account', async () => {
    const { service, userService } = setup();
    jest
      .spyOn(service, 'getUserDataGoogle')
      .mockResolvedValueOnce({
        sub: 'g1',
        given_name: 'Ali',
        name: 'Ali Hassan',
      })
      .mockResolvedValueOnce({ sub: 'g2', name: 'Noura Saad' });

    for (let i = 0; i < 2; i++) {
      await expect(
        service.loginWithGoogle({ auth_code: 'code' } as never),
      ).rejects.toBeInstanceOf(StopAfterCreate);
    }
    expect(
      userService.create.mock.calls.map(
        (c) => (c as unknown as [{ firstName: string }])[0].firstName,
      ),
    ).toEqual(['Ali', 'Noura Saad']);
  });

  it('Apple uses the first name the client sends on the first sign-in', async () => {
    const { service, userService } = setup();
    jest.spyOn(service, 'getUserDataApple').mockResolvedValue({ sub: 'a1' });

    await expect(
      service.loginWithApple({
        identity_token: 't',
        first_name: 'Fatimah',
      } as never),
    ).rejects.toBeInstanceOf(StopAfterCreate);
    expect(userService.create).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Fatimah' }),
    );
  });

  it('leaves existing accounts unchanged (no new name on sign-in)', async () => {
    const { service, userService, userAuthProviderService } = setup();
    jest.spyOn(service, 'getUserDataApple').mockResolvedValue({ sub: 'a1' });
    userAuthProviderService.findByAuthTypeAndAuthId.mockResolvedValue({
      userId: 'u1',
    });

    await expect(
      service.loginWithApple({
        identity_token: 't',
        first_name: 'New Name',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(userService.create).not.toHaveBeenCalled();
    expect(userService.isUsernameTaken).not.toHaveBeenCalled();
  });
});

describe('verifySession expiry (P0.2.7.1)', () => {
  const NOW = Date.parse('2026-10-19T10:00:00Z');

  /** Redis hgetall returns every hash field as a string. */
  function setupSession(expiresAt: string | undefined) {
    const hash: Record<string, string> = {
      session_id: 's1',
      user_id: 'u1',
      status: '1',
    };
    if (expiresAt !== undefined) hash.expiresAt = expiresAt;
    const redisService = { hgetall: jest.fn(async () => hash) };
    const none = {} as never;
    const service = new AuthService(
      none,
      none,
      none,
      none,
      none,
      redisService as never,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
    );
    const revoke = jest
      .spyOn(service, 'revokeSession')
      .mockResolvedValue(undefined);
    return { service, revoke };
  }

  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => jest.restoreAllMocks());

  it('rejects and revokes a session whose stored expiry has passed', async () => {
    // Same string ioredis writes for a Date value (Date#toString).
    const { service, revoke } = setupSession(String(new Date(NOW - 1000)));
    await expect(service.verifySession('s1', 'u1')).resolves.toBeNull();
    expect(revoke).toHaveBeenCalledWith('u1');
  });

  it('accepts a session that has not expired yet', async () => {
    const { service, revoke } = setupSession(String(new Date(NOW + 60_000)));
    await expect(service.verifySession('s1', 'u1')).resolves.toMatchObject({
      session_id: 's1',
    });
    expect(revoke).not.toHaveBeenCalled();
  });

  it('also reads an ISO timestamp', async () => {
    const { service } = setupSession(new Date(NOW - 1).toISOString());
    await expect(service.verifySession('s1', 'u1')).resolves.toBeNull();
  });

  it('treats a missing or unreadable expiry as expired', async () => {
    for (const bad of [undefined, '', 'not-a-date']) {
      const { service, revoke } = setupSession(bad);
      await expect(service.verifySession('s1', 'u1')).resolves.toBeNull();
      expect(revoke).toHaveBeenCalled();
    }
  });
});

describe('refreshToken account status (APP-12)', () => {
  const REFRESH = 'refresh.jwt';

  function setupRefresh(accStatus: UserAccStatus | null) {
    const hash: Record<string, string> = {
      session_id: 's1',
      user_id: 'u1',
      status: '1',
      hashedToken: createHash('sha256').update(REFRESH).digest('hex'),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      lang: 'en',
    };
    const userService = {
      findAccStatusById: jest.fn(async () => accStatus),
    };
    const tokenService = {
      verifyRefreshToken: jest.fn(async () => ({
        session_id: 's1',
        user_id: 'u1',
      })),
      signAccessToken: jest.fn(async () => 'new.access'),
      signRefreshToken: jest.fn(async () => 'new.refresh'),
    };
    const redisService = {
      tryLock: jest.fn(async () => true),
      unlock: jest.fn(async () => undefined),
      hgetall: jest.fn(async () => hash),
      hsetIfField: jest.fn(async () => true),
    };
    const none = {} as never;
    const service = new AuthService(
      userService as never,
      tokenService as never,
      none,
      none,
      none,
      redisService as never,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
    );
    const revoke = jest
      .spyOn(service, 'revokeSession')
      .mockResolvedValue(undefined);
    return { service, revoke, redisService, tokenService, userService };
  }

  afterEach(() => jest.restoreAllMocks());

  it('ACTIVE account rotates tokens', async () => {
    const { service, revoke, redisService } = setupRefresh(
      UserAccStatus.ACTIVE,
    );
    await expect(service.refreshToken(REFRESH)).resolves.toEqual({
      access_token: 'new.access',
      refresh_token: 'new.refresh',
    });
    expect(revoke).not.toHaveBeenCalled();
    expect(redisService.hsetIfField).toHaveBeenCalled();
  });

  it('BLOCKED account: 400 ACCOUNT_NOT_ACTIVE, session revoked, no new tokens', async () => {
    const { service, revoke, redisService, tokenService } = setupRefresh(
      UserAccStatus.BLOCKED,
    );
    const err = await service.refreshToken(REFRESH).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    const body = (err as BadRequestException).getResponse();
    expect(body).toEqual({
      statusCode: 400,
      code: ACCOUNT_NOT_ACTIVE,
      message: 'User account is not active',
    });
    expect(revoke).toHaveBeenCalledWith('u1');
    expect(tokenService.signAccessToken).not.toHaveBeenCalled();
    expect(redisService.hsetIfField).not.toHaveBeenCalled();
    expect(redisService.unlock).toHaveBeenCalled();
  });

  it('deleted user (no status): 401 and session revoked', async () => {
    const { service, revoke } = setupRefresh(null);
    await expect(service.refreshToken(REFRESH)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(revoke).toHaveBeenCalledWith('u1');
  });

  it('BF49 TC-219: the previous token still rotates inside the 5 min grace (the killed launch never saved the new pair)', async () => {
    const { service, redisService } = setupRefresh(UserAccStatus.ACTIVE);
    // a first refresh rotates: the stored token is now one the phone never got
    await service.refreshToken(REFRESH);
    const first = (
      redisService.hsetIfField.mock.calls[0] as unknown[]
    )[3] as Record<string, unknown>;
    expect(first.prevHashedToken).toBe(
      createHash('sha256').update(REFRESH).digest('hex'),
    );
    const hash = (await redisService.hgetall()) as Record<string, string>;
    Object.assign(hash, {
      hashedToken: first.hashedToken as string,
      prevHashedToken: first.prevHashedToken as string,
      rotatedAt: String(first.rotatedAt),
    });
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    // the relaunch sends the previous token: new pair, the first window kept
    await expect(service.refreshToken(REFRESH)).resolves.toEqual({
      access_token: 'new.access',
      refresh_token: 'new.refresh',
    });
    const second = (
      redisService.hsetIfField.mock.calls[1] as unknown[]
    )[3] as Record<string, unknown>;
    expect(second.prevHashedToken).toBeUndefined();
    expect(second.rotatedAt).toBeUndefined();
  });

  it('BF49 TC-219: after the grace window the previous token is refused (401), the session kept', async () => {
    const { service, revoke, redisService } = setupRefresh(
      UserAccStatus.ACTIVE,
    );
    const hash = (await redisService.hgetall()) as Record<string, string>;
    Object.assign(hash, {
      hashedToken: createHash('sha256').update('newer.jwt').digest('hex'),
      prevHashedToken: createHash('sha256').update(REFRESH).digest('hex'),
      rotatedAt: String(Date.now() - service.REFRESH_REUSE_GRACE_MS - 1),
    });
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(service.refreshToken(REFRESH)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(revoke).not.toHaveBeenCalled();
    expect(redisService.hsetIfField).not.toHaveBeenCalled();
  });

  it('BF49 TC-219: a request that waited on the lock gets no grace (a concurrent duplicate: one wins, as before)', async () => {
    const { service, revoke, redisService } = setupRefresh(
      UserAccStatus.ACTIVE,
    );
    const hash = (await redisService.hgetall()) as Record<string, string>;
    Object.assign(hash, {
      hashedToken: createHash('sha256').update('newer.jwt').digest('hex'),
      prevHashedToken: createHash('sha256').update(REFRESH).digest('hex'),
      rotatedAt: String(Date.now()),
    });
    // the other request held the lock and rotated while this one waited
    redisService.tryLock.mockResolvedValueOnce(false);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(service.refreshToken(REFRESH)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(revoke).not.toHaveBeenCalled();
    expect(redisService.hsetIfField).not.toHaveBeenCalled();
  });

  it('wrong refresh token never reads the account status', async () => {
    const { service, revoke, userService } = setupRefresh(
      UserAccStatus.BLOCKED,
    );
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(service.refreshToken('other.jwt')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(userService.findAccStatusById).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
  });
});

describe('BF28 · Legal #3: signing back in within the 30-day grace cancels the deletion', () => {
  function withRequest(req: { _id: string; status: string } | null) {
    const deleteAccReqService = {
      findOpenByUserId: jest.fn(async () => req),
      updateById: jest.fn(async () => ({})),
    };
    const none = {} as never;
    const service = new AuthService(
      none,
      none,
      none,
      deleteAccReqService as never,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
      none,
    );
    return { service, deleteAccReqService };
  }

  it('a pending request is cancelled on sign-in (cancelledAt set)', async () => {
    const { service, deleteAccReqService } = withRequest({
      _id: 'r1',
      status: 'pending',
    });
    await service.getUserAccDelReq('u1');
    expect(deleteAccReqService.updateById).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({
        status: 'cancelled',
        cancelledAt: expect.any(Date),
      }),
    );
  });

  it('no open request: nothing to cancel', async () => {
    const { service, deleteAccReqService } = withRequest(null);
    await expect(service.getUserAccDelReq('u1')).resolves.toBeNull();
    expect(deleteAccReqService.updateById).not.toHaveBeenCalled();
  });

  it('after the grace (purge running) the sign-in is refused, never cancelled', async () => {
    const { service, deleteAccReqService } = withRequest({
      _id: 'r1',
      status: 'deleting',
    });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(service.getUserAccDelReq('u1')).rejects.toThrow();
    expect(deleteAccReqService.updateById).not.toHaveBeenCalled();
  });
});
