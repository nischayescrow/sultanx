import { UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import { SESSION_REPLACED } from '@/modules/auth/session-codes';

function setup(session: unknown, refusal = new UnauthorizedException('plain')) {
  const req: Record<string, unknown> = {
    url: '/user/find',
    headers: { authorization: 'Bearer access.jwt' },
  };
  const tokenService = {
    verifyAccessToken: jest.fn(async () => ({
      session_id: 'phone-1',
      user_id: 'u1',
    })),
  };
  const authService = {
    verifySession: jest.fn(async () => session),
    noActiveSession: jest.fn(async () => refusal),
  };
  const guard = new AuthGuard(
    { getAllAndOverride: () => false } as never,
    tokenService as never,
    authService as never,
  );
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => req }),
  } as never;
  return { guard, context, req, authService, tokenService };
}

describe('AuthGuard session check', () => {
  beforeEach(() =>
    jest.spyOn(console, 'log').mockImplementation(() => undefined),
  );
  afterEach(() => jest.restoreAllMocks());

  it('a live session passes and sets req.user and req.sessionId', async () => {
    const { guard, context, req, authService } = setup({ lang: 'en' });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toBe('u1');
    expect(req.sessionId).toBe('phone-1');
    expect(authService.noActiveSession).not.toHaveBeenCalled();
  });

  it('no live session: throws what noActiveSession answers for this token (SESSION_REPLACED)', async () => {
    const replaced = new UnauthorizedException({ code: SESSION_REPLACED });
    const { guard, context, req, authService } = setup(null, replaced);
    await expect(guard.canActivate(context)).rejects.toBe(replaced);
    expect(authService.noActiveSession).toHaveBeenCalledWith('phone-1', 'u1');
    expect(req.user).toBeUndefined();
  });

  it('an unreadable or expired access token stays a plain 401 (the client refreshes)', async () => {
    const { guard, context, authService, tokenService } = setup(null);
    tokenService.verifyAccessToken.mockResolvedValueOnce(null as never);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(authService.verifySession).not.toHaveBeenCalled();
    expect(authService.noActiveSession).not.toHaveBeenCalled();
  });
});
