import { AuthService } from './auth.service';
import {
  FAKE_GOOGLE_LINK_REFUSED,
  fakeGoogleAuthId,
  fakeGoogleLinkAllowed,
  fakeGoogleLinkListed,
  isFakeGoogleCode,
  parseFakeLinkPlayerIds,
} from './fake-google-link';
import { validate } from '../../config/env/env.validation';
import {
  AuthProviderStatus,
  AuthType,
} from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserAccStatus } from '../user/schemas/user.schema';

/** Dev-only fake Google link for Editor purchase tests (fail closed). */
const CODE = 'fake.google.0123456789abcdef';

function setup() {
  const userService = {
    findByIdFullDoc: jest.fn(async () => ({
      _id: 'u1',
      playerId: '3746024202',
      accStatus: UserAccStatus.ACTIVE,
    })),
    invalidateProfileCaches: jest.fn(async () => undefined),
  };
  const userAuthProviderService = {
    findByUserIdAndAuthType: jest.fn(
      async (_userId: string, authType: AuthType) =>
        authType === AuthType.GUEST
          ? {
              _id: 'g1',
              authType: AuthType.GUEST,
              status: AuthProviderStatus.ACTIVE,
            }
          : null,
    ),
    findByAuthTypeAndAuthId: jest.fn(async () => null),
    create: jest.fn(async () => ({})),
    findActiveByUserId: jest.fn(async () => [{ authType: AuthType.GOOGLE }]),
    updateById: jest.fn(async () => undefined),
  };
  const none = {} as never;
  const service = new AuthService(
    userService as never,
    none,
    none,
    none,
    none,
    {
      countAttempt: jest.fn(async () => ({ count: 1, ttlMs: 0 })),
    } as never,
    none,
    userAuthProviderService as never,
    { getUserLang: jest.fn(async () => 'en') } as never,
    none,
    none,
    { translateByI18: jest.fn((key: string) => key) } as never,
    none,
    none,
  );
  return { service, userAuthProviderService, userService };
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (err) {
    return {
      status: (err as { getStatus?: () => number }).getStatus?.(),
      code: (err as { getResponse?: () => { code?: string } }).getResponse?.()
        ?.code,
    };
  }
  throw new Error('expected a refusal');
}

const KEYS = [
  'NODE_ENV',
  'IAP_VALIDATOR',
  'SOFT_LAUNCH',
  'FAKE_GOOGLE_LINK_PLAYER_IDS',
] as const;
let saved: Record<string, string | undefined>;

function setEnv(env: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const k of KEYS) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
}

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  jest.restoreAllMocks();
});

const DEV = { NODE_ENV: 'development', IAP_VALIDATOR: 'fake' };

describe('fakeGoogleLinkAllowed (fail closed)', () => {
  it.each([
    [{ NODE_ENV: 'development', IAP_VALIDATOR: 'fake' }, true],
    [
      { NODE_ENV: 'development', IAP_VALIDATOR: 'fake', SOFT_LAUNCH: 'false' },
      true,
    ],
    [
      { NODE_ENV: 'development', IAP_VALIDATOR: 'fake', SOFT_LAUNCH: 'true' },
      false,
    ],
    [{ NODE_ENV: 'development', IAP_VALIDATOR: 'google' }, false],
    [{ NODE_ENV: 'development' }, false],
    [{ NODE_ENV: 'test', IAP_VALIDATOR: 'fake' }, false],
    [{ NODE_ENV: 'production', IAP_VALIDATOR: 'fake' }, false],
    [{ IAP_VALIDATOR: 'fake' }, false],
    [{}, false],
  ])('%j → %s', (env, allowed) => {
    expect(fakeGoogleLinkAllowed(env)).toBe(allowed);
  });

  it('spots fake codes in any case and with spaces; real codes are not fake', () => {
    expect(isFakeGoogleCode(CODE)).toBe(true);
    expect(isFakeGoogleCode(' FAKE.Google.abcdefgh')).toBe(true);
    expect(isFakeGoogleCode('4/0AeanS0abc')).toBe(false);
    expect(isFakeGoogleCode(undefined)).toBe(false);
  });

  it('accepts only the exact shape, on an allowed server', () => {
    expect(fakeGoogleAuthId(CODE, DEV)).toBe(CODE);
    expect(fakeGoogleAuthId('fake.google.short', DEV)).toBeNull();
    expect(fakeGoogleAuthId('FAKE.GOOGLE.0123456789', DEV)).toBeNull();
    expect(fakeGoogleAuthId('fake.google.bad$chars!!', DEV)).toBeNull();
    expect(fakeGoogleAuthId(CODE, { NODE_ENV: 'production' })).toBeNull();
  });
});

describe('POST /auth/link/provider with a fake Google code', () => {
  it('dev server + fake receipts: links without calling Google, marks the row, disables the guest', async () => {
    setEnv(DEV);
    const { service, userAuthProviderService, userService } = setup();
    const google = jest.spyOn(service, 'getUserDataGoogle');

    const res = await service.linkAuthProvider('u1', {
      authType: AuthType.GOOGLE,
      auth_code: CODE,
    });

    expect(google).not.toHaveBeenCalled();
    expect(
      userAuthProviderService.findByAuthTypeAndAuthId,
    ).toHaveBeenCalledWith(AuthType.GOOGLE, CODE);
    expect(userAuthProviderService.create).toHaveBeenCalledWith({
      userId: 'u1',
      authType: AuthType.GOOGLE,
      authId: CODE,
      metaData: { fake: true },
    });
    expect(userAuthProviderService.updateById).toHaveBeenCalledWith('g1', {
      status: AuthProviderStatus.DISABLED,
    });
    expect(userService.invalidateProfileCaches).toHaveBeenCalledWith('u1');
    expect(res.providers).toEqual([AuthType.GOOGLE]);
  });

  it.each([
    ['production', { NODE_ENV: 'production', IAP_VALIDATOR: 'fake' }],
    ['test', { NODE_ENV: 'test', IAP_VALIDATOR: 'fake' }],
    ['NODE_ENV unset', { IAP_VALIDATOR: 'fake' }],
    ['real receipts', { NODE_ENV: 'development', IAP_VALIDATOR: 'google' }],
    ['soft launch', { ...DEV, SOFT_LAUNCH: 'true' }],
  ])(
    '%s → 400 FAKE_GOOGLE_LINK_REFUSED, no Google call, no row',
    async (_n, env) => {
      setEnv(env);
      const { service, userAuthProviderService } = setup();
      const google = jest.spyOn(service, 'getUserDataGoogle');

      await expect(
        refusal(
          service.linkAuthProvider('u1', {
            authType: AuthType.GOOGLE,
            auth_code: CODE,
          }),
        ),
      ).resolves.toEqual({ status: 400, code: FAKE_GOOGLE_LINK_REFUSED });
      expect(google).not.toHaveBeenCalled();
      expect(userAuthProviderService.create).not.toHaveBeenCalled();
      expect(userAuthProviderService.updateById).not.toHaveBeenCalled();
    },
  );

  it('a malformed fake code is refused even on a dev server', async () => {
    setEnv(DEV);
    const { service, userAuthProviderService } = setup();
    await expect(
      refusal(
        service.linkAuthProvider('u1', {
          authType: AuthType.GOOGLE,
          auth_code: 'FAKE.GOOGLE.0123456789',
        }),
      ),
    ).resolves.toEqual({ status: 400, code: FAKE_GOOGLE_LINK_REFUSED });
    expect(userAuthProviderService.create).not.toHaveBeenCalled();
  });
});

/** The linking account in setup() is Player ID 3746024202. */
const ME = '3746024202';

describe('FAKE_GOOGLE_LINK_PLAYER_IDS (shared test server, listed Captains only)', () => {
  it('parses 10-digit ids split by commas / spaces and reports the rest', () => {
    const { ids, bad } = parseFakeLinkPlayerIds(
      ' 3746024202, 1234567890 \t 42,abcdefghij',
    );
    expect([...ids]).toEqual(['3746024202', '1234567890']);
    expect(bad).toEqual(['42', 'abcdefghij']);
    expect(parseFakeLinkPlayerIds(undefined).ids.size).toBe(0);
  });

  it.each([
    [{ FAKE_GOOGLE_LINK_PLAYER_IDS: ME }, ME, true],
    [{ FAKE_GOOGLE_LINK_PLAYER_IDS: `1111111111,${ME}` }, ME, true],
    [{ NODE_ENV: 'staging', FAKE_GOOGLE_LINK_PLAYER_IDS: ME }, ME, true],
    [{ FAKE_GOOGLE_LINK_PLAYER_IDS: '1111111111' }, ME, false],
    [{ FAKE_GOOGLE_LINK_PLAYER_IDS: '' }, ME, false],
    [{}, ME, false],
    [{ FAKE_GOOGLE_LINK_PLAYER_IDS: ME }, null, false],
    [{ NODE_ENV: 'production', FAKE_GOOGLE_LINK_PLAYER_IDS: ME }, ME, false],
    [{ SOFT_LAUNCH: 'true', FAKE_GOOGLE_LINK_PLAYER_IDS: ME }, ME, false],
  ])('%j, player %s → %s', (env, playerId, listed) => {
    expect(fakeGoogleLinkListed(playerId, env)).toBe(listed);
    expect(fakeGoogleAuthId(CODE, env, playerId) === CODE).toBe(listed);
  });

  it('a listed Captain still needs the exact code shape', () => {
    expect(
      fakeGoogleAuthId(
        'fake.google.bad$chars!!',
        {
          FAKE_GOOGLE_LINK_PLAYER_IDS: ME,
        },
        ME,
      ),
    ).toBeNull();
  });

  it('links a listed Captain on a server with real receipts (the live test server)', async () => {
    setEnv({ IAP_VALIDATOR: 'google', FAKE_GOOGLE_LINK_PLAYER_IDS: ME });
    const { service, userAuthProviderService } = setup();
    const google = jest.spyOn(service, 'getUserDataGoogle');

    const res = await service.linkAuthProvider('u1', {
      authType: AuthType.GOOGLE,
      auth_code: CODE,
    });

    expect(google).not.toHaveBeenCalled();
    expect(userAuthProviderService.create).toHaveBeenCalledWith({
      userId: 'u1',
      authType: AuthType.GOOGLE,
      authId: CODE,
      metaData: { fake: true },
    });
    expect(res.providers).toEqual([AuthType.GOOGLE]);
  });

  it('refuses a Captain who is not listed (400, no Google call, no row)', async () => {
    setEnv({
      IAP_VALIDATOR: 'google',
      FAKE_GOOGLE_LINK_PLAYER_IDS: '1111111111',
    });
    const { service, userAuthProviderService } = setup();
    const google = jest.spyOn(service, 'getUserDataGoogle');
    await expect(
      refusal(
        service.linkAuthProvider('u1', {
          authType: AuthType.GOOGLE,
          auth_code: CODE,
        }),
      ),
    ).resolves.toEqual({ status: 400, code: FAKE_GOOGLE_LINK_REFUSED });
    expect(google).not.toHaveBeenCalled();
    expect(userAuthProviderService.create).not.toHaveBeenCalled();
  });

  it('sign-in never takes a fake code, even for a listed Captain', async () => {
    setEnv({ FAKE_GOOGLE_LINK_PLAYER_IDS: ME });
    const { service } = setup();
    await expect(
      refusal(
        service.loginWithGoogle({
          auth_code: CODE,
          primaryPlatform: 0,
        } as never),
      ),
    ).resolves.toEqual({ status: 400, code: FAKE_GOOGLE_LINK_REFUSED });
  });

  describe('env validation', () => {
    const base: Record<string, string> = Object.fromEntries(
      [
        'PORT',
        'MONGODB_URI',
        'REDIS_URI',
        'REDIS_HOST',
        'REDIS_PORT',
        'REDIS_USERNAME',
        'REDIS_PASSWORD',
        'CACHE_TTL',
        'GOOGLE_CLIENT_ID',
        'GOOGLE_CLIENT_SECRET',
        'ACCESS_TOKEN_SECRET',
        'ACCESS_TOKEN_EXPIRES_IN',
        'REFRESH_TOKEN_SECRET',
        'REFRESH_TOKEN_EXPIRES_IN',
        'FIREBASE_PROJECT_ID',
        'FIREBASE_CLIENT_EMAIL',
        'FIREBASE_PRIVATE_KEY',
        'APPLE_CLIENT_ID',
        'LEVEL_BASE_XP',
        'LEVEL_MUTIPLIER',
        'DEFAULT_LANGUAGE',
        'THROTTLE_SHORT_TTL_MS',
        'THROTTLE_SHORT_LIMIT',
        'THROTTLE_TTL_MS',
        'THROTTLE_LIMIT',
      ].map((k) => [k, 'x']),
    );

    it('takes a list of Player IDs, or nothing', () => {
      expect(() => validate({ ...base })).not.toThrow();
      expect(() =>
        validate({ ...base, FAKE_GOOGLE_LINK_PLAYER_IDS: `${ME}, 1111111111` }),
      ).not.toThrow();
    });

    it('refuses a malformed entry and any list on production', () => {
      expect(() =>
        validate({ ...base, FAKE_GOOGLE_LINK_PLAYER_IDS: `${ME},abc` }),
      ).toThrow(/10-digit/);
      expect(() =>
        validate({
          ...base,
          NODE_ENV: 'production',
          FAKE_GOOGLE_LINK_PLAYER_IDS: ME,
        }),
      ).toThrow(/production/);
    });
  });
});

describe('POST /auth/login/google never takes a fake code', () => {
  it('refused before any Google call, even on a dev server with fake receipts', async () => {
    setEnv(DEV);
    const { service } = setup();
    await expect(
      refusal(
        service.loginWithGoogle({
          auth_code: CODE,
          primaryPlatform: 0,
        } as never),
      ),
    ).resolves.toEqual({ status: 400, code: FAKE_GOOGLE_LINK_REFUSED });
  });
});
