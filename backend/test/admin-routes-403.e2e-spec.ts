/**
 * P0.2.1.3: every seed/reset/test route is ADMIN-only. A real player token
 * (guest login on the full AppModule) gets 403 on all 12 routes, and no token
 * gets 401. Each route is only called after its AdminGuard metadata is
 * confirmed, so a missing guard fails the test without running the seed.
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

type RouteInfo = { method: string; path: string; adminGuarded: boolean };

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
        routes.push({
          method: RequestMethod[method ?? RequestMethod.GET],
          path: joinPath(base, sub),
          adminGuarded: guards.includes(AdminGuard),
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
});
