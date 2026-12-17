import { UnauthorizedException } from '@nestjs/common';
import { AuthMiddleware } from './auth.middleware';
import { UserAccStatus, UserRole } from '@/modules/user/schemas/user.schema';

const USER_ID = '64b000000000000000000001';

function setup(account: { role: UserRole; accStatus: UserAccStatus }) {
  const tokens = {
    verifyAccessToken: jest
      .fn()
      .mockResolvedValue({ user_id: USER_ID, session_id: 'sess-1' }),
  };
  const auth = { verifySession: jest.fn().mockResolvedValue(true) };
  const users = { findById: jest.fn().mockResolvedValue({ data: account }) };
  const middleware = new AuthMiddleware(
    tokens as never,
    auth as never,
    users as never,
  );
  const req = { headers: { authorization: 'Bearer abc' } } as never;
  const next = jest.fn();
  return { middleware, req, next };
}

describe('AuthMiddleware', () => {
  beforeEach(() => {
    // The middleware logs every refusal.
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('should be defined', () => {
    expect(
      new AuthMiddleware({} as never, {} as never, {} as never),
    ).toBeDefined();
  });

  it('lets an active staff account through and sets its role', async () => {
    const { middleware, req, next } = setup({
      role: UserRole.LIVE_OPS,
      accStatus: UserAccStatus.ACTIVE,
    });
    await middleware.use(req, {} as never, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect((req as { staffRole?: UserRole }).staffRole).toBe(UserRole.LIVE_OPS);
  });

  it('BF68 A3: refuses a deactivated staff account even with a valid session', async () => {
    const { middleware, req, next } = setup({
      role: UserRole.ADMIN,
      accStatus: UserAccStatus.BLOCKED,
    });
    await expect(middleware.use(req, {} as never, next)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('refuses a player account', async () => {
    const { middleware, req, next } = setup({
      role: undefined as unknown as UserRole,
      accStatus: UserAccStatus.ACTIVE,
    });
    await expect(middleware.use(req, {} as never, next)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(next).not.toHaveBeenCalled();
  });
});
