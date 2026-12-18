import { BadRequestException, ConflictException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthLinkCode, SWITCH_TICKET_TTL_S } from './auth-link-codes';
import {
  AuthProviderStatus,
  AuthType,
} from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserAccStatus } from '../user/schemas/user.schema';

/**
 * BF82 (Authentication #9, SET-10c/d): a guest whose link hits LINK_CONFLICT may
 * switch to the provider's account; signed-in accounts never can. The guest is
 * never merged and can't be reached again.
 */
function setup(opts: {
  /** Active sign-ins per user id. */
  providers?: Record<string, AuthType[]>;
  /** Row that owns the provider identity (link lookup and switch re-check). */
  ownerRow?: { userId: string } | null;
  createError?: Error;
  ticket?: unknown;
  setFails?: boolean;
  targetStatus?: UserAccStatus;
}) {
  const store = new Map<string, string>();
  if (opts.ticket !== undefined)
    store.set('auth:switch:guest1', JSON.stringify(opts.ticket));

  const userService = {
    findByIdFullDoc: jest.fn(async (id: string) =>
      id === 'owner1'
        ? {
            _id: 'owner1',
            playerId: '4829105736',
            firstName: 'Ahmed',
            lastName: '',
            picture: '',
            totalCoins: 0,
            totalTickets: 0,
            totalRc: 1200,
            totalRg: 30,
            totalXp: 5000,
            totalDriftScore: 0,
            rankText: 'Salik',
            rank: 1,
            level: 7,
            levelTarget: 0,
            tutorialProgress: 4,
            selectedMode: null,
            accStatus: opts.targetStatus ?? UserAccStatus.ACTIVE,
          }
        : { _id: id, accStatus: UserAccStatus.ACTIVE, playerId: '1111111111' },
    ),
    invalidateProfileCaches: jest.fn(async () => undefined),
    resolveSelectedMode: jest.fn(async () => 'drift_duel'),
  };
  const userAuthProviderService = {
    findByUserIdAndAuthType: jest.fn(async (userId: string, t: AuthType) =>
      userId === 'guest1' && t === AuthType.GUEST
        ? {
            _id: 'grow1',
            authType: AuthType.GUEST,
            status: AuthProviderStatus.ACTIVE,
          }
        : null,
    ),
    findByAuthTypeAndAuthId: jest.fn(async () =>
      opts.ownerRow === undefined ? { userId: 'owner1' } : opts.ownerRow,
    ),
    create: jest.fn(async () => {
      if (opts.createError) throw opts.createError;
      return {};
    }),
    findActiveByUserId: jest.fn(async (userId: string) =>
      (opts.providers?.[userId] ?? [AuthType.GUEST]).map((authType) => ({
        authType,
      })),
    ),
    updateById: jest.fn(async () => undefined),
  };
  const gameSettingService = { getUserLang: jest.fn(async () => 'en') };
  const localService = { translateByI18: jest.fn((key: string) => key) };
  const redisService = {
    countAttempt: jest.fn(async () => ({ count: 1, ttlMs: 3_600_000 })),
    set: jest.fn(async (key: string, data: unknown) => {
      if (opts.setFails) throw new Error('redis down');
      store.set(key, JSON.stringify(data));
      return 'OK';
    }),
    getdel: jest.fn(async (key: string) => {
      const v = store.get(key) ?? null;
      store.delete(key);
      return v;
    }),
  };
  const deviceTokens = { deleteByUserId: jest.fn(async () => 1) };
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
    none, // config (BF83 username check)
    deviceTokens as never,
  );
  const spy = service as unknown as Record<string, () => Promise<unknown>>;
  jest
    .spyOn(spy, 'getUserDataGoogle')
    .mockResolvedValue({ sub: 'google-sub-1' });
  const createSession = jest
    .spyOn(spy, 'createSession')
    .mockResolvedValue({ access_token: 'at-owner', refresh_token: 'rt-owner' });
  const revokeSession = jest
    .spyOn(spy, 'revokeSession')
    .mockResolvedValue(undefined);
  jest.spyOn(spy, 'getUserAccDelReq').mockResolvedValue(undefined);
  const refuseInactive = jest
    .spyOn(spy, 'refuseInactiveSignIn')
    .mockRejectedValue(new BadRequestException('User account is not active!'));
  return {
    service,
    store,
    redisService,
    userAuthProviderService,
    deviceTokens,
    createSession,
    revokeSession,
    refuseInactive,
  };
}

const linkGoogle = { authType: AuthType.GOOGLE, auth_code: 'code' };

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (err) {
    const e = err as {
      getStatus?: () => number;
      getResponse?: () => Record<string, unknown>;
    };
    return { status: e.getStatus?.(), body: e.getResponse?.() ?? {} };
  }
  throw new Error('expected a refusal');
}

describe('BF82 LINK_CONFLICT for a guest (SET-10c)', () => {
  it('a guest gets can_switch and a one-time ticket for the verified identity', async () => {
    const { service, store, redisService } = setup({});
    const r = await refusal(service.linkAuthProvider('guest1', linkGoogle));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe(AuthLinkCode.LINK_CONFLICT);
    expect(r.body.can_switch).toBe(true);
    expect(redisService.set).toHaveBeenCalledWith(
      'auth:switch:guest1',
      { authType: AuthType.GOOGLE, authId: 'google-sub-1', ownerId: 'owner1' },
      SWITCH_TICKET_TTL_S,
    );
    expect(store.has('auth:switch:guest1')).toBe(true);
  });

  it('a signed-in account keeps the plain conflict (SET-10a), no ticket', async () => {
    const { service, redisService } = setup({
      providers: { user1: [AuthType.APPLE] },
    });
    const r = await refusal(service.linkAuthProvider('user1', linkGoogle));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe(AuthLinkCode.LINK_CONFLICT);
    expect(r.body.can_switch).toBeUndefined();
    expect(redisService.set).not.toHaveBeenCalled();
  });

  it('no ticket stored (Redis down) → plain conflict', async () => {
    const { service } = setup({ setFails: true });
    const r = await refusal(service.linkAuthProvider('guest1', linkGoogle));
    expect(r.status).toBe(409);
    expect(r.body.can_switch).toBeUndefined();
  });

  it('lost unique-index race → the winner is the switch target', async () => {
    const { service, redisService, userAuthProviderService } = setup({
      createError: new ConflictException('dup'),
    });
    userAuthProviderService.findByAuthTypeAndAuthId
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({ userId: 'owner2' });
    const r = await refusal(service.linkAuthProvider('guest1', linkGoogle));
    expect(r.body.can_switch).toBe(true);
    expect(redisService.set).toHaveBeenCalledWith(
      'auth:switch:guest1',
      expect.objectContaining({ ownerId: 'owner2' }),
      SWITCH_TICKET_TTL_S,
    );
  });
});

describe('BF82 POST /auth/switch/provider (SET-10d)', () => {
  const ticket = {
    authType: AuthType.GOOGLE,
    authId: 'google-sub-1',
    ownerId: 'owner1',
  };

  it('signs in to the provider account and retires the guest for good', async () => {
    const s = setup({ ticket });
    const res = await s.service.switchToLinkedAccount('guest1');

    expect(res.access_token).toBe('at-owner');
    expect(res.refresh_token).toBe('rt-owner');
    expect(res.data.id).toBe('4829105736');
    expect(res.data.level).toBe(7);
    expect(res.data.totalRc).toBe(1200);
    expect(res).not.toHaveProperty('guest_secret');
    expect(s.createSession).toHaveBeenCalledWith('owner1');

    // never merged, never reachable: guest sign-in off, pushes and session gone
    expect(s.userAuthProviderService.updateById).toHaveBeenCalledWith('grow1', {
      status: AuthProviderStatus.DISABLED,
    });
    expect(s.deviceTokens.deleteByUserId).toHaveBeenCalledWith('guest1');
    expect(s.revokeSession).toHaveBeenCalledWith('guest1');
    expect(s.store.has('auth:switch:guest1')).toBe(false);
  });

  it('the ticket works once', async () => {
    const s = setup({ ticket });
    await s.service.switchToLinkedAccount('guest1');
    const r = await refusal(s.service.switchToLinkedAccount('guest1'));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe(AuthLinkCode.SWITCH_NOT_AVAILABLE);
    expect(s.createSession).toHaveBeenCalledTimes(1);
  });

  it('no ticket → 400 SWITCH_NOT_AVAILABLE, guest untouched', async () => {
    const s = setup({});
    const r = await refusal(s.service.switchToLinkedAccount('guest1'));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe(AuthLinkCode.SWITCH_NOT_AVAILABLE);
    expect(s.userAuthProviderService.updateById).not.toHaveBeenCalled();
    expect(s.revokeSession).not.toHaveBeenCalled();
  });

  it('a signed-in account → 403 SWITCH_GUEST_ONLY', async () => {
    const s = setup({
      ticket,
      providers: { guest1: [AuthType.GOOGLE] },
    });
    const r = await refusal(s.service.switchToLinkedAccount('guest1'));
    expect(r.status).toBe(403);
    expect(r.body.code).toBe(AuthLinkCode.SWITCH_GUEST_ONLY);
    expect(s.createSession).not.toHaveBeenCalled();
  });

  it('provider moved since the conflict → 400, guest untouched', async () => {
    const s = setup({ ticket, ownerRow: { userId: 'someone-else' } });
    const r = await refusal(s.service.switchToLinkedAccount('guest1'));
    expect(r.body.code).toBe(AuthLinkCode.SWITCH_NOT_AVAILABLE);
    expect(s.userAuthProviderService.updateById).not.toHaveBeenCalled();
  });

  it('suspended target → sign-in refusal, guest untouched', async () => {
    const s = setup({ ticket, targetStatus: UserAccStatus.BLOCKED });
    const r = await refusal(s.service.switchToLinkedAccount('guest1'));
    expect(r.status).toBe(400);
    expect(s.refuseInactive).toHaveBeenCalledWith(
      'owner1',
      'User account is not active!',
    );
    expect(s.userAuthProviderService.updateById).not.toHaveBeenCalled();
    expect(s.revokeSession).not.toHaveBeenCalled();
    expect(s.createSession).not.toHaveBeenCalled();
  });

  it('an unreadable ticket counts as none', async () => {
    const s = setup({ ticket: { authType: AuthType.GUEST, authId: 1 } });
    const r = await refusal(s.service.switchToLinkedAccount('guest1'));
    expect(r.body.code).toBe(AuthLinkCode.SWITCH_NOT_AVAILABLE);
  });
});
