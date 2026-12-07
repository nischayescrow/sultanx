import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { ACCESS_KEY, type AccessRule } from './access.decorators';
import { PermissionGuard } from './permission.guard';
import { canAccess, grantsFor } from './permissions';

const ctx = (
  rule: AccessRule | undefined,
  method: string,
  staffRole?: UserRole,
): { context: ExecutionContext; reflector: Reflector } => {
  const reflector = new Reflector();
  jest
    .spyOn(reflector, 'getAllAndOverride')
    .mockImplementation((key) => (key === ACCESS_KEY ? rule : undefined));
  const context = {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ method, staffRole }) }),
  } as unknown as ExecutionContext;
  return { context, reflector };
};

const run = (rule: AccessRule | undefined, method: string, role?: UserRole) => {
  const { context, reflector } = ctx(rule, method, role);
  return new PermissionGuard(reflector).canActivate(context);
};

describe('PermissionGuard', () => {
  it('lets public routes through without a role', () => {
    expect(run({ kind: 'public' }, 'POST')).toBe(true);
  });

  it('rejects non-staff on protected routes', () => {
    expect(() => run({ kind: 'anyStaff' }, 'GET')).toThrow(
      UnauthorizedException,
    );
  });

  it('makes routes without a rule ADMIN-only', () => {
    expect(run(undefined, 'GET', UserRole.ADMIN)).toBe(true);
    expect(() => run(undefined, 'GET', UserRole.LIVE_OPS)).toThrow(
      ForbiddenException,
    );
  });

  it('allows any staff on anyStaff routes', () => {
    expect(run({ kind: 'anyStaff' }, 'GET', UserRole.VIEWER)).toBe(true);
  });

  it('keeps adminOnly routes for ADMIN', () => {
    expect(() => run({ kind: 'adminOnly' }, 'POST', UserRole.SUPPORT)).toThrow(
      ForbiddenException,
    );
  });

  it('uses GET for read and other methods for write', () => {
    const rule: AccessRule = { kind: 'area', area: 'design' };
    expect(run(rule, 'GET', UserRole.LIVE_OPS)).toBe(true);
    expect(() => run(rule, 'PATCH', UserRole.LIVE_OPS)).toThrow(
      ForbiddenException,
    );
    expect(run(rule, 'PATCH', UserRole.DESIGN)).toBe(true);
  });

  it('honours a forced level', () => {
    const rule: AccessRule = { kind: 'area', area: 'design', level: 'write' };
    expect(() => run(rule, 'GET', UserRole.LIVE_OPS)).toThrow(
      ForbiddenException,
    );
  });
});

describe('permission matrix (GDD roles)', () => {
  it('lets Live-Ops edit lobby-type pages but not design values', () => {
    expect(canAccess(UserRole.LIVE_OPS, 'liveops', 'write')).toBe(true);
    expect(canAccess(UserRole.LIVE_OPS, 'design', 'write')).toBe(false);
  });

  it('keeps Support away from Lobby Config (Lobby Config R8)', () => {
    expect(canAccess(UserRole.SUPPORT, 'liveops', 'read')).toBe(false);
    expect(canAccess(UserRole.SUPPORT, 'players', 'write')).toBe(true);
  });

  it("§106: Support reads a Captain's history (players) but never the full audit log", () => {
    expect(canAccess(UserRole.SUPPORT, 'players', 'read')).toBe(true);
    expect(canAccess(UserRole.SUPPORT, 'audit', 'read')).toBe(false);
  });

  it('keeps push-only roles on notifications', () => {
    for (const role of [UserRole.MARKETING, UserRole.VIEWER, UserRole.LEAD]) {
      expect(canAccess(role, 'notifications', 'read')).toBe(true);
      expect(canAccess(role, 'players', 'read')).toBe(false);
    }
    expect(canAccess(UserRole.VIEWER, 'notifications', 'write')).toBe(false);
  });

  it('gives ADMIN every area', () => {
    expect(Object.keys(grantsFor(UserRole.ADMIN))).toHaveLength(11);
  });

  it('QA (M26d, ADM-47): test-account gifts and player read only', () => {
    expect(UserRole.QA).toBe(8);
    expect(canAccess(UserRole.QA, 'testAccounts', 'write')).toBe(true);
    expect(canAccess(UserRole.QA, 'players', 'read')).toBe(true);
    expect(canAccess(UserRole.QA, 'players', 'write')).toBe(false);
    for (const area of ['dashboard', 'liveops', 'design', 'store', 'audit'] as const) {
      expect(canAccess(UserRole.QA, area, 'read')).toBe(false);
    }
    // The Test account switch is ADMIN-only.
    expect(() => run({ kind: 'adminOnly' }, 'POST', UserRole.QA)).toThrow(
      ForbiddenException,
    );
    // No other role may give to test accounts.
    for (const role of [UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.SUPPORT, UserRole.LEAD]) {
      expect(canAccess(role, 'testAccounts', 'read')).toBe(false);
    }
  });
});
