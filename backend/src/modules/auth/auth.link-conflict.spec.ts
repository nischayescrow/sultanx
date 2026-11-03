import { ConflictException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthLinkCode } from './auth-link-codes';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserAccStatus } from '../user/schemas/user.schema';

/** M12 link/unlink codes (Authentication Rules 9-10, SET-10a/b). */
function setup(opts: {
  ownTypeRow?: unknown;
  otherAccountRow?: unknown;
  createError?: Error;
  activeProviders?: { _id: string; authType: AuthType }[];
  /** Link / unlink actions already counted this hour (Rule 15). */
  linkChanges?: number;
}) {
  let linkChanges = opts.linkChanges ?? 0;
  const redisService = {
    checkRateLimit: jest.fn(
      async (_key: string, limit: number) => ++linkChanges <= limit,
    ),
  };
  const userService = {
    findByIdFullDoc: jest.fn(async () => ({
      _id: 'u1',
      accStatus: UserAccStatus.ACTIVE,
    })),
    invalidateProfileCaches: jest.fn(async () => undefined),
  };
  const userAuthProviderService = {
    findByUserIdAndAuthType: jest.fn(async () => opts.ownTypeRow ?? null),
    findByAuthTypeAndAuthId: jest.fn(async () => opts.otherAccountRow ?? null),
    create: jest.fn(async () => {
      if (opts.createError) throw opts.createError;
      return {};
    }),
    findActiveByUserId: jest.fn(async () => opts.activeProviders ?? []),
    deleteById: jest.fn(async () => undefined),
    updateById: jest.fn(async () => undefined),
  };
  const gameSettingService = { getUserLang: jest.fn(async () => 'en') };
  const localService = { translateByI18: jest.fn((key: string) => key) };
  const none = {} as never;
  const service = new AuthService(
    userService as never,
    none,
    none,
    none,
    none,
    redisService as never,
    none,
    userAuthProviderService as never,
    gameSettingService as never,
    none,
    none,
    localService as never,
    none,
  );
  jest
    .spyOn(
      service as unknown as { getUserDataGoogle: () => Promise<unknown> },
      'getUserDataGoogle',
    )
    .mockResolvedValue({ sub: 'google-sub-1' });
  return { service, userAuthProviderService, redisService };
}

const linkGoogle = { authType: AuthType.GOOGLE, auth_code: 'code' };

async function codeOf(p: Promise<unknown>): Promise<unknown> {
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

describe('POST /auth/link/provider codes (Rule 9, SET-10a)', () => {
  it('identity linked to another account → 409 LINK_CONFLICT, no row written', async () => {
    const { service, userAuthProviderService } = setup({
      otherAccountRow: { userId: 'u2' },
    });
    await expect(
      codeOf(service.linkAuthProvider('u1', linkGoogle)),
    ).resolves.toEqual({ status: 409, code: AuthLinkCode.LINK_CONFLICT });
    expect(userAuthProviderService.create).not.toHaveBeenCalled();
  });

  it('unique-index race on create → 409 LINK_CONFLICT (no merge)', async () => {
    const { service } = setup({ createError: new ConflictException('dup') });
    await expect(
      codeOf(service.linkAuthProvider('u1', linkGoogle)),
    ).resolves.toEqual({ status: 409, code: AuthLinkCode.LINK_CONFLICT });
  });

  it('same type already on this account → 409 PROVIDER_ALREADY_LINKED', async () => {
    const { service } = setup({
      ownTypeRow: { authType: AuthType.GOOGLE },
    });
    await expect(
      codeOf(service.linkAuthProvider('u1', linkGoogle)),
    ).resolves.toEqual({
      status: 409,
      code: AuthLinkCode.PROVIDER_ALREADY_LINKED,
    });
  });

  it('keeps the old message text the client matches on', async () => {
    const { service } = setup({ otherAccountRow: { userId: 'u2' } });
    await expect(service.linkAuthProvider('u1', linkGoogle)).rejects.toThrow(
      /already linked to another account/,
    );
  });
});

describe('POST /auth/unlink/provider codes (Rule 10, SET-10b)', () => {
  it('only sign-in method → 409 UNLINK_BLOCKED, nothing deleted', async () => {
    const { service, userAuthProviderService } = setup({
      activeProviders: [{ _id: 'p1', authType: AuthType.GOOGLE }],
    });
    await expect(
      codeOf(service.unlinkAuthProvider('u1', AuthType.GOOGLE)),
    ).resolves.toEqual({ status: 409, code: AuthLinkCode.UNLINK_BLOCKED });
    expect(userAuthProviderService.deleteById).not.toHaveBeenCalled();
  });

  it('type not linked → 400 PROVIDER_NOT_LINKED', async () => {
    const { service } = setup({
      activeProviders: [{ _id: 'p1', authType: AuthType.GOOGLE }],
    });
    await expect(
      codeOf(service.unlinkAuthProvider('u1', AuthType.APPLE)),
    ).resolves.toEqual({ status: 400, code: AuthLinkCode.PROVIDER_NOT_LINKED });
  });

  it('two methods → unlinks one', async () => {
    const { service, userAuthProviderService } = setup({
      activeProviders: [
        { _id: 'p1', authType: AuthType.GOOGLE },
        { _id: 'p2', authType: AuthType.APPLE },
      ],
    });
    await service.unlinkAuthProvider('u1', AuthType.APPLE);
    expect(userAuthProviderService.deleteById).toHaveBeenCalledWith('p2');
  });
});

describe('link / unlink rate limit (Rule 15, MF10)', () => {
  it('a 6th action in the hour → 429 LINK_RATE_LIMITED, nothing written', async () => {
    const { service, userAuthProviderService } = setup({ linkChanges: 5 });
    await expect(
      codeOf(service.linkAuthProvider('u1', linkGoogle)),
    ).resolves.toEqual({ status: 429, code: AuthLinkCode.LINK_RATE_LIMITED });
    await expect(service.linkAuthProvider('u1', linkGoogle)).rejects.toThrow(
      'Too many sign-in changes. Try again in an hour.',
    );
    expect(userAuthProviderService.create).not.toHaveBeenCalled();
  });

  it('link and unlink share one limit; failed attempts count', async () => {
    const { service, redisService } = setup({
      otherAccountRow: { userId: 'u2' },
      activeProviders: [{ _id: 'p1', authType: AuthType.GOOGLE }],
    });
    for (let i = 0; i < 3; i++) {
      await expect(
        codeOf(service.linkAuthProvider('u1', linkGoogle)),
      ).resolves.toMatchObject({ code: AuthLinkCode.LINK_CONFLICT });
    }
    for (let i = 0; i < 2; i++) {
      await expect(
        codeOf(service.unlinkAuthProvider('u1', AuthType.GOOGLE)),
      ).resolves.toMatchObject({ code: AuthLinkCode.UNLINK_BLOCKED });
    }
    await expect(
      codeOf(service.unlinkAuthProvider('u1', AuthType.GOOGLE)),
    ).resolves.toEqual({ status: 429, code: AuthLinkCode.LINK_RATE_LIMITED });
    expect(redisService.checkRateLimit).toHaveBeenCalledWith(
      'auth:link-changes:u1',
      5,
      3600,
    );
  });
});
