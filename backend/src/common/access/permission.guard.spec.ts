import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { CrewConfigController } from '@/modules/crew-config/crew-config.controller';
import { AuditController } from '@/modules/audit/audit.controller';
import { CrewController } from '@/modules/crew/crew.controller';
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

/** Runs the guard on a real controller route, with its real decorators. */
const runRoute = (
  controller: abstract new (...args: never[]) => unknown,
  handler: string,
  method: string,
  staffRole: UserRole,
) => {
  const context = {
    getType: () => 'http',
    getHandler: () =>
      (controller.prototype as Record<string, unknown>)[handler],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ method, staffRole }) }),
  } as unknown as ExecutionContext;
  return new PermissionGuard(new Reflector()).canActivate(context);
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

  it('BF68 item 8 (Ashish §88): the audit log is Admin and Lead only; open, search and export give Live Ops and Design a 403', () => {
    for (const role of [UserRole.LIVE_OPS, UserRole.DESIGN]) {
      expect(canAccess(role, 'audit', 'read')).toBe(false);
      for (const handler of ['search', 'export']) {
        expect(() => runRoute(AuditController, handler, 'GET', role)).toThrow(
          ForbiddenException,
        );
      }
    }
    for (const role of [UserRole.ADMIN, UserRole.LEAD]) {
      for (const handler of ['search', 'export']) {
        expect(runRoute(AuditController, handler, 'GET', role)).toBe(true);
      }
    }
    // The areas they keep are unchanged.
    expect(canAccess(UserRole.LIVE_OPS, 'liveops', 'write')).toBe(true);
    expect(canAccess(UserRole.DESIGN, 'design', 'write')).toBe(true);
  });

  it('keeps push-only roles on notifications', () => {
    for (const role of [UserRole.MARKETING, UserRole.VIEWER, UserRole.LEAD]) {
      expect(canAccess(role, 'notifications', 'read')).toBe(true);
      expect(canAccess(role, 'players', 'read')).toBe(false);
    }
    expect(canAccess(UserRole.VIEWER, 'notifications', 'write')).toBe(false);
  });

  it('gives ADMIN every area', () => {
    expect(Object.keys(grantsFor(UserRole.ADMIN))).toHaveLength(12);
  });

  it('QA (M26d, ADM-47): test-account gifts and player read only', () => {
    expect(UserRole.QA).toBe(8);
    expect(canAccess(UserRole.QA, 'testAccounts', 'write')).toBe(true);
    expect(canAccess(UserRole.QA, 'players', 'read')).toBe(true);
    expect(canAccess(UserRole.QA, 'players', 'write')).toBe(false);
    for (const area of [
      'dashboard',
      'liveops',
      'design',
      'store',
      'audit',
    ] as const) {
      expect(canAccess(UserRole.QA, area, 'read')).toBe(false);
    }
    // The Test account switch is ADMIN-only.
    expect(() => run({ kind: 'adminOnly' }, 'POST', UserRole.QA)).toThrow(
      ForbiddenException,
    );
    // No other role may give to test accounts.
    for (const role of [
      UserRole.LIVE_OPS,
      UserRole.DESIGN,
      UserRole.SUPPORT,
      UserRole.LEAD,
    ]) {
      expect(canAccess(role, 'testAccounts', 'read')).toBe(false);
    }
  });
});

describe('Crew Config access (QA TC-736 / TC-743; writers: user 2026-12-08)', () => {
  const writes = [
    ['create', 'POST'],
    ['update', 'PATCH'],
    ['delete', 'DELETE'],
  ] as const;
  const reads = [
    ['search', 'GET'],
    ['findById', 'GET'],
  ] as const;

  it('puts Crew Config on its own area, not on social', () => {
    expect(new Reflector().get(ACCESS_KEY, CrewConfigController)).toEqual({
      kind: 'area',
      area: 'crewConfig',
      level: undefined,
    });
  });

  it('refuses every Crew Config route to SUPPORT, reads included', () => {
    for (const [handler, method] of [...writes, ...reads]) {
      expect(() =>
        runRoute(CrewConfigController, handler, method, UserRole.SUPPORT),
      ).toThrow(ForbiddenException);
    }
  });

  it('lets ADMIN, DESIGN and LIVE_OPS read and save Crew Config', () => {
    for (const role of [UserRole.ADMIN, UserRole.DESIGN, UserRole.LIVE_OPS]) {
      for (const [handler, method] of [...writes, ...reads]) {
        expect(runRoute(CrewConfigController, handler, method, role)).toBe(
          true,
        );
      }
    }
  });

  it('keeps LEAD, MARKETING, VIEWER and QA out of Crew Config', () => {
    for (const role of [
      UserRole.LEAD,
      UserRole.MARKETING,
      UserRole.VIEWER,
      UserRole.QA,
    ]) {
      expect(canAccess(role, 'crewConfig', 'read')).toBe(false);
      expect(() =>
        runRoute(CrewConfigController, 'update', 'PATCH', role),
      ).toThrow(ForbiddenException);
    }
  });

  it('leaves Support on the Crews page (social), which is a separate route', () => {
    expect(runRoute(CrewController, 'search', 'GET', UserRole.SUPPORT)).toBe(
      true,
    );
    expect(canAccess(UserRole.SUPPORT, 'crewConfig', 'read')).toBe(false);
  });
});
