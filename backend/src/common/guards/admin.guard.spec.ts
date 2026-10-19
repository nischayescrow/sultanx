import {
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminGuard } from './admin.guard';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { isStaffRole, UserRole } from '@/modules/user/schemas/user.schema';

@Controller('probe')
class ProbeController {
  @AdminOnly()
  @Get('seed')
  seed() {}

  @AdminOnly(UserRole.LIVE_OPS)
  @Get('lobby')
  lobby() {}

  @AdminOnly(UserRole.DESIGN)
  @Get('rewards')
  rewards() {}
}

type Handler = keyof ProbeController;

function contextFor(handler: Handler, user?: string): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => ProbeController.prototype[handler],
    getClass: () => ProbeController,
  } as unknown as ExecutionContext;
}

describe('AdminGuard role matrix', () => {
  const roleOf: Record<string, UserRole | undefined> = {
    admin: UserRole.ADMIN,
    liveOps: UserRole.LIVE_OPS,
    design: UserRole.DESIGN,
    player: undefined,
  };
  const userService = {
    isAdmin: jest.fn(
      async (userId: string) => roleOf[userId] === UserRole.ADMIN,
    ),
    hasAnyRole: jest.fn(async (userId: string, roles: UserRole[]) => {
      const role = roleOf[userId];
      return role !== undefined && roles.includes(role);
    }),
  };
  const guard = new AdminGuard(userService as never, new Reflector());

  const cases: Array<[Handler, string, boolean]> = [
    ['seed', 'admin', true],
    ['seed', 'liveOps', false],
    ['seed', 'design', false],
    ['seed', 'player', false],
    ['lobby', 'admin', true],
    ['lobby', 'liveOps', true],
    ['lobby', 'design', false],
    ['lobby', 'player', false],
    ['rewards', 'admin', true],
    ['rewards', 'liveOps', false],
    ['rewards', 'design', true],
    ['rewards', 'player', false],
  ];

  it.each(cases)('%s route, %s → allowed=%s', async (handler, user, ok) => {
    const run = guard.canActivate(contextFor(handler, user));
    if (ok) {
      await expect(run).resolves.toBe(true);
    } else {
      await expect(run).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('keeps the plain isAdmin check on ADMIN-only routes', async () => {
    userService.isAdmin.mockClear();
    userService.hasAnyRole.mockClear();
    await guard.canActivate(contextFor('seed', 'admin'));
    expect(userService.isAdmin).toHaveBeenCalledWith('admin');
    expect(userService.hasAnyRole).not.toHaveBeenCalled();
  });

  it('rejects a request with no authenticated user', async () => {
    await expect(
      guard.canActivate(contextFor('seed', undefined)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('treats every staff role as staff and players as not', () => {
    expect(isStaffRole(UserRole.ADMIN)).toBe(true);
    expect(isStaffRole(UserRole.LIVE_OPS)).toBe(true);
    expect(isStaffRole(UserRole.DESIGN)).toBe(true);
    expect(isStaffRole(undefined)).toBe(false);
    expect(isStaffRole(null)).toBe(false);
  });
});
