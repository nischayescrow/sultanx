import { BadRequestException, ImATeapotException } from '@nestjs/common';
import { AuthService } from './auth.service';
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
  );
  return { service, userService, userAuthProviderService, takenNames, checked };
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
