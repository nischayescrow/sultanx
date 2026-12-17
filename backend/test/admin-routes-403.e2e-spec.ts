/**
 * P0.2.1.3: every seed/reset/test route is ADMIN-only. A real player token
 * (guest login on the full AppModule) gets 403 on all 12 routes, and no token
 * gets 401. Each route is only called after its AdminGuard metadata is
 * confirmed, so a missing guard fails the test without running the seed.
 *
 * M26a (shared roles 2026-10-22): staff with MARKETING 4, VIEWER 5 or
 * SUPPORT 7 get 403 on every AdminGuard route. LEAD 6 passes only the T35
 * config reads and the approve route (called with an unknown key, so 404).
 * M07: the notification admin API (ADM-22…29) lets roles 4–6 in per its
 * role matrix (NOTIF_ROUTE_ROLES).
 * M10: SUPPORT 7 passes only the ADM-18 report queue (SUPPORT_ROUTES;
 * Customer Support #13 human review) and gets 403 everywhere else.
 * M13: plus the support ticket, appeal and suspension routes.
 * M11: plus the admin panel's crew changes (EV-025, source `admin`).
 * M26c: LEAD reads the live item catalog (ADM-15) and approves / rejects
 * price changes. BF14: the notif experiment picker is a campaign read (4–6).
 * BF42: LEAD reads the lobby backgrounds (ADM-51).
 * M26d: QA 8 passes only the ADM-17b test-account reads and the gift route
 * (QA_ROUTES), not even the Overview.
 * BF34b: LEAD reads ranked activation and activates (NEW-2), and proposes
 * design changes (NEW-6); the request list is DESIGN only; the test-send
 * quota (#14), the opt-out ticker (NEW-16), segment requests (NEW-15) and
 * the image upload status (NEW-14) are notif reads; LEAD reads the
 * warehouse analytics (#3 / #15). SUPPORT and QA get none of them, except
 * segment requests (GDD Notifications, Segments: every admin role).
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

/** The only routes LEAD may pass (T35 reads + approve, ADM-44 weeks, ADM-33 exposures, ADM-12 deals, ADM-13 retro, ADM-50). */
const LEAD_ROUTES = [
  'GET /config/admin',
  'GET /config/admin/:key',
  'GET /config/admin/:key/history',
  'GET /config/admin/:key/versions/:version',
  'POST /config/admin/:key/versions/:version/approve',
  // M26 §65 M1: LEAD writes `ab` per ab_roles (other keys: CONFIG_NOT_EDITOR).
  'POST /config/admin/:key/validate',
  'POST /config/admin/:key/drafts',
  'POST /config/admin/:key/versions/:version/activate',
  'POST /config/admin/:key/rollback',
  // BF42 ADM-51: lobby backgrounds, view-only (Lobby Config #33–35).
  'GET /config/admin/lobby-backgrounds',
  'GET /reward/admin/weeks',
  'GET /reward-grant/admin/achievement-stats',
  // M26 ADM-33 / 35: exposures + SRM (read only).
  'GET /analytics/admin/ab-exposures',
  // M26 ADM-12: deals overview + checks (Bilkesh signs off deals, #32).
  'GET /store/admin/deals',
  'GET /store/admin/deal-check',
  // M26 ADM-13: Friday retro read.
  'GET /store/admin/retro',
  // M26 ADM-50: leaderboard settings, view-only.
  'GET /leaderboard/admin/settings',
  // M26 §65 M2: A/B governance (writes per ab_roles; never writes `ab`).
  'GET /ab/admin/experiments',
  'GET /ab/admin/experiments/:expId',
  'GET /ab/admin/experiments/:expId/collisions',
  'PUT /ab/admin/experiments/:expId/spec',
  'PUT /ab/admin/experiments/:expId/plan',
  'POST /ab/admin/experiments/:expId/approvals',
  'PUT /ab/admin/experiments/:expId/autostop',
  'POST /ab/admin/experiments/:expId/decision',
  // BF34a #15: staged rollout / halt / resume (ramp = ADMIN, LEAD).
  'POST /ab/admin/experiments/:expId/rollout',
  'GET /ab/admin/decisions',
  'GET /ab/admin/autostop-rules',
  // BF34a NEW-12: PUT /ab/admin/autostop-rules/:ruleId is ADMIN only.
  // M26c ADM-15 / 15c: live item catalog reads, price-change sign-off.
  'GET /catalog/admin/items',
  'GET /catalog/admin/items/:code',
  'GET /catalog/admin/next-id',
  'POST /catalog/admin/items/check',
  'GET /catalog/admin/price-changes',
  'POST /catalog/admin/price-changes/:id/approve',
  'POST /catalog/admin/price-changes/:id/reject',
];

/** M26d ADM-17b / ADM-47: the only routes QA 8 may pass (test-account gifts). */
const QA_ROUTES = [
  'GET /admin/qa/test-accounts/:userId',
  'GET /admin/qa/gift-items',
  'POST /admin/qa/test-accounts/:userId/gifts',
];

/**
 * The only routes SUPPORT may pass: the ADM-18 moderation queue (M10), and
 * M13 ADM-18b Suspend, ADM-17b Moderation, ADM-20 appeals, ADM-21 tickets,
 * and the M11 admin crew changes.
 */
const SUPPORT_ROUTES = [
  'GET /reports/admin',
  'GET /reports/admin/:caseId',
  'POST /reports/admin/:caseId/dismiss',
  'GET /support/admin/tickets',
  'GET /support/admin/tickets/:ticketNo',
  'GET /support/admin/tickets/:ticketNo/attachments/:kind',
  'POST /support/admin/tickets/:ticketNo/reply',
  'GET /support/admin/appeals',
  'GET /support/admin/appeals/:ticketNo',
  'POST /support/admin/appeals/:ticketNo/decision',
  'POST /support/admin/report-cases/:caseId/suspend',
  'GET /support/admin/players/:playerId/suspensions',
  // M18b: Captains flagged for review (2+ RG pack refunds in 90 days).
  'GET /iap/admin/review-flags',
  // M21: Rename Card review + grant (STO-27), name removal, ban.
  'GET /support/admin/tickets/:ticketNo/rename-cards',
  'POST /support/admin/tickets/:ticketNo/rename-card',
  'POST /support/admin/report-cases/:caseId/remove-username',
  'POST /support/admin/report-cases/:caseId/remove-crew-name',
  'POST /support/admin/players/:playerId/ban',
  // M11: admin panel crew changes through the crew service (EV-025).
  'POST /crew/admin',
  'DELETE /crew/admin/:id',
  'DELETE /crew/admin/:id/members/:playerId',
];

/** M26 ADM-02 Overview: every staff role lands here (counts only). */
const ALL_STAFF_ROUTES = ['GET /admin/overview'];

/** MARKETING 4, VIEWER 5, LEAD 6 (the notif read roles). */
const NOTIF_READ = [4, 5, 6];

/**
 * M07 notification admin API: the shared roles 4–7 each route lets in
 * (ADM-22…29 role matrix in notif-admin.controller). Routes not listed
 * (pause, resume, reschedule, kill switch write) are ADMIN / LIVE_OPS only.
 */
const NOTIF_ROUTE_ROLES: Record<string, number[]> = {
  'GET /v1/admin/notif/catalog': NOTIF_READ,
  'GET /v1/admin/templates': NOTIF_READ,
  'POST /v1/admin/templates': [4],
  'POST /v1/admin/templates/:id/submit': [4],
  'POST /v1/admin/templates/:id/approve': [6],
  'POST /v1/admin/templates/:id/archive': [4],
  'POST /v1/admin/notif/lint': NOTIF_READ,
  'GET /v1/admin/campaigns': NOTIF_READ,
  'GET /v1/admin/campaigns/running': NOTIF_READ,
  'GET /v1/admin/campaigns/caps-preview': NOTIF_READ,
  'GET /v1/admin/campaigns/:id': NOTIF_READ,
  'POST /v1/admin/campaigns': [4],
  'PATCH /v1/admin/campaigns/:id': [4],
  'POST /v1/admin/campaigns/:id/submit': [4],
  'POST /v1/admin/campaigns/:id/approve': [6],
  'POST /v1/admin/campaigns/:id/request-changes': [6],
  'POST /v1/admin/campaigns/:id/cancel': [4],
  'GET /v1/admin/notif/schedule': NOTIF_READ,
  'GET /v1/admin/test-devices': NOTIF_READ,
  'POST /v1/admin/test-devices': [4],
  'DELETE /v1/admin/test-devices/:id': [4],
  'POST /v1/admin/test-send': [4],
  'GET /v1/admin/segments': NOTIF_READ,
  'GET /v1/admin/segments/:id/preview': NOTIF_READ,
  'GET /v1/admin/killswitch': [5, 6],
  'GET /v1/admin/notif/guardrails': NOTIF_READ,
  'GET /v1/admin/analytics/campaign/:id': NOTIF_READ,
  'GET /v1/admin/analytics/categories': NOTIF_READ,
  // BF14: LY-05 experiment picker in the Campaign Builder (campaign read).
  'GET /v1/admin/notif/experiments': NOTIF_READ,
  // BF34b #14 (N-08): test sends left this hour (campaign read).
  'GET /v1/admin/test-send/quota': NOTIF_READ,
  // BF34b NEW-16: opt-out ticker (monitor read).
  'GET /v1/admin/notif/optout-ticker': NOTIF_READ,
  // BF34b NEW-15: Request new segment + the request list, every admin role
  // (Maulik §103 #5: a ticket and an audit row only).
  'POST /v1/admin/segments/requests': [4, 5, 6, 7, 8],
  'GET /v1/admin/segments/requests': [4, 5, 6, 7, 8],
  // Maulik §108 #7: only ADMIN moves a segment request (SEGMENT_REQUEST_MOVERS).
  'POST /v1/admin/segments/requests/:id/status': [],
  // BF34b NEW-14: push image upload (template editors) + bucket status.
  'GET /v1/admin/media/status': NOTIF_READ,
  'POST /v1/admin/media/images': [4],
};

/**
 * BF34a (Maulik §97, soft-launch admin gate): the shared roles 4–8 each new
 * route lets in. SUPPORT gets only what its pages need.
 */
const BF34A_ROUTE_ROLES: Record<string, number[]> = {
  // #1 ADM-03c / ADM-08b live counts (config readers: VIEWER, LEAD).
  'GET /admin/overview/live': [5, 6],
  // #10 ADM-18b player record, ADM-17 search summary, Rename Card by player.
  'GET /support/admin/players/:playerId/record': [7],
  'GET /support/admin/players/summary': [7],
  // Maulik §106: Captain's history (SUPPORT + QA; LIVE_OPS / DESIGN not counted here).
  'GET /support/admin/players/:playerId/history': [7, 8],
  'POST /support/admin/players/:playerId/rename-card': [7],
  // NEW-11 ADM-17b Unblock: ADMIN, LEAD (Nischay 2026-11-30 #2).
  'POST /support/admin/players/:playerId/unblock': [6],
  // #12 ADM-19a / 19b anti-cheat reads (actions are ADMIN only).
  'GET /anti-cheat/admin/layers': [7],
  'GET /anti-cheat/admin/flags': [7],
  'GET /anti-cheat/admin/counts': [7],
  'GET /anti-cheat/admin/flags/:flagId': [7],
};

/**
 * BF34b (Maulik §97): the shared roles 4–8 each new route lets in.
 * SUPPORT and QA need none of them.
 */
const BF34B_ROUTE_ROLES: Record<string, number[]> = {
  // NEW-2 ADM-04 ranked activation: Bilkesh (LEAD) reads and approves.
  'GET /ranked-activation/admin': [6],
  'POST /ranked-activation/admin/:mode/activate': [6],
  // NEW-6 ADM-45: LIVE_OPS, DESIGN, LEAD propose and (§108 #6) view the list.
  'POST /design-change/admin': [6],
  'GET /design-change/admin': [6],
  // Row 12: only Ashish (DESIGN) moves a request on.
  'POST /design-change/admin/:id/status': [],
  // #3 / #15 warehouse reads (config-page readers: LIVE_OPS, DESIGN, LEAD).
  'GET /warehouse/admin/status': [6],
  'GET /warehouse/admin/convergence': [6],
  'GET /warehouse/admin/car-basket': [6],
  'GET /warehouse/admin/ab/:expId': [6],
};

/** BF34a / BF34b routes a given shared role passes. */
const bf34aRoutesFor = (role: number) =>
  Object.entries({ ...BF34A_ROUTE_ROLES, ...BF34B_ROUTE_ROLES })
    .filter(([, roles]) => roles.includes(role))
    .map(([key]) => key);

/** Notif routes a given shared role passes (segment requests: every role). */
const notifRoutesFor = (role: number) =>
  Object.entries(NOTIF_ROUTE_ROLES)
    .filter(([, roles]) => roles.includes(role))
    .map(([key]) => key);

/** The shared roles 4–8 a route lets in (ADMIN and roles 2–3 not counted). */
const sharedRolesFor = (key: string): number[] =>
  BF34A_ROUTE_ROLES[key] ??
  BF34B_ROUTE_ROLES[key] ??
  NOTIF_ROUTE_ROLES[key] ??
  (ALL_STAFF_ROUTES.includes(key)
    ? [4, 5, 6, 7]
    : LEAD_ROUTES.includes(key)
      ? [6]
      : SUPPORT_ROUTES.includes(key)
        ? [7]
        : QA_ROUTES.includes(key)
          ? [8]
          : []);

/** A concrete URL for a route pattern; unknown ids so nothing is found. */
const concrete = (path: string) =>
  path.replace(/:version\b/g, '1').replace(/:\w+/g, 'e2e_nope');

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

  describe('shared staff roles 4–8 (M26a, M26d)', () => {
    const staff: Record<number, GuestSession> = {};

    beforeAll(async () => {
      for (const role of [4, 5, 6, 7, 8]) {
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

    const keyOf = (r: RouteInfo) => `${r.method} ${r.path}`;

    it('roles 4–8 are granted only by the T35 LEAD routes, the M07 notif matrix, the M10 report queue and the M26d QA routes', () => {
      const shared = (roles: number[]) =>
        roles.filter((role) => role >= 4).sort((a, b) => a - b);
      expect(
        guarded()
          .map((r) => `${keyOf(r)} [${shared(r.roles).join(',')}]`)
          .sort(),
      ).toEqual(
        guarded()
          .map(
            (r) =>
              `${keyOf(r)} [${shared(sharedRolesFor(keyOf(r))).join(',')}]`,
          )
          .sort(),
      );
      // No stale matrix rows: every listed route exists and is guarded.
      const keys = new Set(guarded().map(keyOf));
      expect(
        [
          ...LEAD_ROUTES,
          ...SUPPORT_ROUTES,
          ...QA_ROUTES,
          ...Object.keys(NOTIF_ROUTE_ROLES),
          ...Object.keys(BF34A_ROUTE_ROLES),
          ...Object.keys(BF34B_ROUTE_ROLES),
          ...ALL_STAFF_ROUTES,
        ].filter((k) => !keys.has(k)),
      ).toEqual([]);
      expect(
        guarded()
          .filter((r) => r.roles.includes(7))
          .map(keyOf)
          .sort(),
      ).toEqual(
        [
          ...SUPPORT_ROUTES,
          ...ALL_STAFF_ROUTES,
          ...bf34aRoutesFor(7),
          ...notifRoutesFor(7),
        ].sort(),
      );
      expect(
        guarded()
          .filter((r) => r.roles.includes(8))
          .map(keyOf)
          .sort(),
      ).toEqual(
        [...QA_ROUTES, ...bf34aRoutesFor(8), ...notifRoutesFor(8)].sort(),
      );
    });

    it.each([4, 5, 6, 7, 8])(
      'role %i passes only its granted routes and gets 403 on every other AdminGuard route',
      async (role) => {
        for (const r of guarded()) {
          const res = await call(r, staff[role].accessToken);
          const allowed = sharedRolesFor(keyOf(r)).includes(role);
          if (allowed ? res.status === 403 : res.status !== 403) {
            throw new Error(`${keyOf(r)} → ${res.status}`);
          }
        }
      },
      120000,
    );
  });
});
