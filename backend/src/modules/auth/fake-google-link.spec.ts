import { AuthService } from './auth.service';
import {
  FAKE_GOOGLE_LINK_REFUSED,
  fakeGoogleAuthId,
  fakeGoogleLinkAllowed,
  isFakeGoogleCode,
} from './fake-google-link';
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

const KEYS = ['NODE_ENV', 'IAP_VALIDATOR', 'SOFT_LAUNCH'] as const;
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
