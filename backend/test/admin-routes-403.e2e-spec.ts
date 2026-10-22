/**
 * P0.2.1.3: every seed/reset/test route is ADMIN-only. A real player token
 * (guest login on the full AppModule) gets 403 on all 12 routes, and no token
 * gets 401. Each route is only called after its AdminGuard metadata is
 * confirmed, so a missing guard fails the test without running the seed.
 *
 * M26a (shared roles 2026-10-22): staff with MARKETING 4, VIEWER 5 or
 * SUPPORT 7 get 403 on every AdminGuard route. LEAD 6 passes only the T35
 * config reads and the approve route (called with an unknown key, so 404).
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=admin-routes-403
 */
// The harness (AppModule) must load before AdminGuard: importing the guard
// first changes the circular-import order and breaks PlayerRankService DI.
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import request from 'supertest';
import { AdminGuard } from '../src/common/guards/admin.guard';
import { ADMIN_ROLES_KEY } from '../src/common/decorators/admin-roles.constant';
import { Types } from 'mongoose';

/** The 12 guarded dev/ops routes (Full_Plan P0.2.1). */
const ADMIN_ROUTES = [
  '/inventory/seed',
  '/inventory/seedEquipe',
  '/leaderboard/seed',
  '/leaderboard/reset',
  '/missions/seed',
  '/player-rank-state/seed',
  '/achievement-progress/seed',
  '/reward/seed',
  '/reward/progress/reset',
  '/game-setting/seed',
  '/recent-player/seed',
  '/level-progress/test',
] as const;

const SEED_RESET_TEST = /(^|\/)(seed\w*|reset|test)(\/|$)/i;

type RouteInfo = {
  method: string;
  path: string;
  adminGuarded: boolean;
  /** `@AdminOnly(...roles)` besides ADMIN. */
  roles: number[];
};

/** The only routes LEAD may pass (T35 reads + approve). */
const LEAD_ROUTES = [
  'GET /config/admin',
  'GET /config/admin/:key',
  'GET /config/admin/:key/history',
  'GET /config/admin/:key/versions/:version',
  'POST /config/admin/:key/versions/:version/approve',
];

/** A concrete URL for a route pattern; unknown ids so nothing is found. */
const concrete = (path: string) =>
  path.replace(/:version/g, '1').replace(/:\w+/g, 'e2e_nope');

const joinPath = (base: unknown, sub: unknown): string => {
  const parts = [base, sub]
    .flatMap((p) => (Array.isArray(p) ? p : [p]))
    .filter((p): p is string => typeof p === 'string' && p.length > 0)
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
  return `/${parts.join('/')}`;
};

/** Every controller handler in the booted app with its path and guard list. */
function collectRoutes(h: E2eHarness): RouteInfo[] {
  const routes: RouteInfo[] = [];
  for (const mod of h.app.get(ModulesContainer).values()) {
    for (const wrapper of mod.controllers.values()) {
      const ctor = wrapper.metatype as
        (new (...a: unknown[]) => unknown) | null;
      if (!ctor) continue;
      const base: unknown = Reflect.getMetadata(PATH_METADATA, ctor);
      const proto = ctor.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const sub: unknown = Reflect.getMetadata(PATH_METADATA, handler);
        if (sub === undefined) continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as
          RequestMethod | undefined;
        const guards = [
          ...((Reflect.getMetadata(GUARDS_METADATA, ctor) as unknown[]) ?? []),
          ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ??
            []),
        ];
        const roles =
          (Reflect.getMetadata(ADMIN_ROLES_KEY, handler) as
            number[] | undefined) ??
          (Reflect.getMetadata(ADMIN_ROLES_KEY, ctor) as
            number[] | undefined) ??
          [];
        routes.push({
          method: RequestMethod[method ?? RequestMethod.GET],
          path: joinPath(base, sub),
          adminGuarded: guards.includes(AdminGuard),
          roles,
        });
      }
    }
  }
  return routes;
}

describe('Admin-only seed/reset/test routes (e2e)', () => {
  let h: E2eHarness;
  let player: GuestSession;
  let routes: RouteInfo[];

  beforeAll(async () => {
    h = await createE2eHarness();
    routes = collectRoutes(h);
    player = await h.auth('admin-403');
    // session.userId is the public playerId; track the Mongo id for cleanup.
    const link = await h.connection
      .collection('userAuthProviders')
      .findOne({ authType: 3, authId: player.authId });
    if (link?.userId) h.cleanup.trackUser(String(link.userId));
  }, 120000);

  afterAll(async () => {
    if (h) await closeHarness(h);
  });

  it('every seed/reset/test route in the app carries AdminGuard', () => {
    const matching = routes.filter((r) => SEED_RESET_TEST.test(r.path));
    expect(matching.filter((r) => !r.adminGuarded)).toEqual([]);
    expect(matching.map((r) => r.path).sort()).toEqual(
      [...ADMIN_ROUTES].sort(),
    );
  });

  it.each(ADMIN_ROUTES)('GET %s is 403 for a player token', async (path) => {
    const route = routes.find((r) => r.path === path && r.method === 'GET');
    // Never call a route whose guard is missing: it would seed the dev DB.
    expect(route?.adminGuarded).toBe(true);

    const res = await request(h.server)
      .get(path)
      .set(h.authHeader(player.accessToken));
    expect(res.status).toBe(403);
  });

  it.each(ADMIN_ROUTES)('GET %s is 401 without a token', async (path) => {
    const res = await request(h.server).get(path);
    expect(res.status).toBe(401);
  });

  describe('shared staff roles 4–7 (M26a)', () => {
    const staff: Record<number, GuestSession> = {};

    beforeAll(async () => {
      for (const role of [4, 5, 6, 7]) {
        const s = await h.auth(`admin-403-role${role}`);
        await h.connection
          .collection('users')
          .updateOne(
            { _id: new Types.ObjectId(s.mongoId) },
            { $set: { role } },
          );
        staff[role] = s;
      }
    }, 120000);

    const guarded = () => routes.filter((r) => r.adminGuarded);
    const call = (r: RouteInfo, token: string) => {
      const url = concrete(r.path);
      const req =
        r.method === 'POST'
          ? request(h.server).post(url)
          : r.method === 'PATCH'
            ? request(h.server).patch(url)
            : r.method === 'DELETE'
              ? request(h.server).delete(url)
              : r.method === 'PUT'
                ? request(h.server).put(url)
                : request(h.server).get(url);
      return req.set(h.authHeader(token));
    };

    it('no route grants MARKETING, VIEWER or SUPPORT; only the T35 reads and approve grant LEAD', () => {
      for (const r of guarded()) {
        expect(r.roles.filter((role) => [4, 5, 7].includes(role))).toEqual([]);
      }
      expect(
        guarded()
          .filter((r) => r.roles.includes(6))
          .map((r) => `${r.method} ${r.path}`)
          .sort(),
      ).toEqual([...LEAD_ROUTES].sort());
    });

    it.each([4, 5, 7])(
      'role %i gets 403 on every AdminGuard route',
      async (role) => {
        for (const r of guarded()) {
          const res = await call(r, staff[role].accessToken);
          if (res.status !== 403) {
            throw new Error(`${r.method} ${r.path} → ${res.status}`);
          }
        }
      },
      120000,
    );

    it('LEAD gets 403 everywhere except the T35 reads and approve', async () => {
      for (const r of guarded()) {
        const res = await call(r, staff[6].accessToken);
        const allowed = LEAD_ROUTES.includes(`${r.method} ${r.path}`);
        if (allowed ? res.status === 403 : res.status !== 403) {
          throw new Error(`${r.method} ${r.path} → ${res.status}`);
        }
      }
    }, 120000);
  });
});
