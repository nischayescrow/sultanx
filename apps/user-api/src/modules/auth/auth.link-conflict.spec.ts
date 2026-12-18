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
  /** Link/unlink actions counted this hour, this one included (Rule 15). */
  linkActions?: number;
  redisDown?: boolean;
}) {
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
  const redisService = {
    countAttempt: jest.fn(async () => {
      if (opts.redisDown) throw new Error('redis down');
      return { count: opts.linkActions ?? 1, ttlMs: 1_800_000 };
    }),
  };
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
    none,
  );
  const getUserDataGoogle = jest
    .spyOn(
      service as unknown as { getUserDataGoogle: () => Promise<unknown> },
      'getUserDataGoogle',
    )
    .mockResolvedValue({ sub: 'google-sub-1' });
  return { service, userAuthProviderService, redisService, getUserDataGoogle };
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

describe('link/unlink rate limit (Authentication Rule 15)', () => {
  const twoMethods = [
    { _id: 'p1', authType: AuthType.GOOGLE },
    { _id: 'p2', authType: AuthType.APPLE },
  ];

  it('link and unlink share one per-account budget: 5 an hour', async () => {
    const { service, redisService } = setup({ activeProviders: twoMethods });
    await service.linkAuthProvider('u1', linkGoogle);
    await service.unlinkAuthProvider('u1', AuthType.APPLE);
    expect(redisService.countAttempt).toHaveBeenCalledTimes(2);
    for (const call of redisService.countAttempt.mock.calls as unknown[][]) {
      expect(call).toEqual(['auth:link-rl:u1', 3_600_000, 5, 3_600_000]);
    }
  });

  it('5th action in the hour still goes through', async () => {
    const { service, userAuthProviderService } = setup({ linkActions: 5 });
    await service.linkAuthProvider('u1', linkGoogle);
    expect(userAuthProviderService.create).toHaveBeenCalled();
  });

  it('6th link → 429 LINK_RATE_LIMITED, no provider call, no row written', async () => {
    const { service, userAuthProviderService, getUserDataGoogle } = setup({
      linkActions: 6,
    });
    await expect(
      codeOf(service.linkAuthProvider('u1', linkGoogle)),
    ).resolves.toEqual({ status: 429, code: AuthLinkCode.LINK_RATE_LIMITED });
    expect(getUserDataGoogle).not.toHaveBeenCalled();
    expect(userAuthProviderService.create).not.toHaveBeenCalled();
  });

  it('6th unlink → 429 LINK_RATE_LIMITED, nothing deleted', async () => {
    const { service, userAuthProviderService } = setup({
      activeProviders: twoMethods,
      linkActions: 6,
    });
    await expect(
      codeOf(service.unlinkAuthProvider('u1', AuthType.APPLE)),
    ).resolves.toEqual({ status: 429, code: AuthLinkCode.LINK_RATE_LIMITED });
    expect(userAuthProviderService.deleteById).not.toHaveBeenCalled();
  });

  it('tells the client how long to wait', async () => {
    const { service } = setup({ linkActions: 6 });
    const err = await service
      .linkAuthProvider('u1', linkGoogle)
      .catch((e: { getResponse: () => unknown }) => e.getResponse());
    expect(err).toMatchObject({ retry_after_s: 1800 });
  });

  it('Redis down → the action is not blocked', async () => {
    const { service, userAuthProviderService } = setup({ redisDown: true });
    await service.linkAuthProvider('u1', linkGoogle);
    expect(userAuthProviderService.create).toHaveBeenCalled();
  });
});
