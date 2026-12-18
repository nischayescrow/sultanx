/**
 * Maintenance & version control (P8.2) on the full app:
 * - public `GET /config/client?build=` evaluates the version policy for any
 *   build and serves the maintenance block (the policy is stubbed in memory,
 *   so the shared dev config never blocks real clients);
 * - new match tickets are paused from the 5-minute warning (503
 *   MAINTENANCE); Training (`solo`) stays open in every phase;
 * - the admin editor API is Live-Ops/Admin only, validates bodies, and a
 *   store-URL edit goes through the audited config path (restored after).
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=app-status
 */
import { randomUUID } from 'crypto';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RemoteConfigService } from '../src/modules/config/config.service';
import type { ConfigKey } from '../src/modules/config/keys/registry';
import { VERSION_POLICY_DEFAULTS } from '../src/modules/config/keys/version-policy.schema';

describe('App status: version policy + maintenance (e2e)', () => {
  let h: E2eHarness;
  let player: GuestSession;
  let admin: GuestSession;
  let config: RemoteConfigService;

  beforeAll(async () => {
    h = await createE2eHarness();
    config = h.app.get(RemoteConfigService);
    player = await h.auth('app-status-player');
    admin = await h.auth('app-status-admin');
    // UserRole.ADMIN = 1 on a disposable guest; cleanup deletes it.
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(admin.mongoId) },
        { $set: { role: 1 } },
      );
  }, 180000);

  afterAll(async () => {
    jest.restoreAllMocks();
    await closeHarness(h);
  }, 180000);

  /** Serves `payload` for one key from memory; other keys read normally. */
  function stubKey(key: ConfigKey, payload: unknown) {
    const real = config.getActive.bind(config);
    return jest
      .spyOn(config, 'getActive')
      .mockImplementation(async (k: ConfigKey, opts?: { fresh?: boolean }) =>
        k === key
          ? ({ key: k, version: 999, payload } as never)
          : real(k as never, opts),
      );
  }

  describe('GET /config/client?build= (public, before sign-in)', () => {
    it('serves the client and maintenance blocks without a token', async () => {
      const res = await request(h.server).get('/config/client?build=1');
      expect(res.status).toBe(200);
      expect(res.body.data.client).toEqual(
        expect.objectContaining({
          build: 1,
          update_required: expect.any(Boolean),
          update_recommended: expect.any(Boolean),
          store_urls: expect.any(Object),
        }),
      );
      expect(res.body.data.maintenance).toEqual(
        expect.objectContaining({ phase: expect.any(String), warning_s: 300 }),
      );
      expect(res.body.data.versions).toEqual(
        expect.objectContaining({
          version_policy: expect.any(Number),
          maintenance: expect.any(Number),
        }),
      );
    });

    it('MSV / recommended apply to any build, no per-build row needed', async () => {
      const spy = stubKey('version_policy', {
        ...VERSION_POLICY_DEFAULTS,
        msv: 900_000_010,
        recommended: 900_000_012,
        latest: 900_000_012,
      });
      try {
        const get = async (build: number) =>
          (await request(h.server).get(`/config/client?build=${build}`)).body
            .data.client;
        expect(await get(900_000_009)).toMatchObject({
          update_required: true,
          update_recommended: false,
          msv: 900_000_010,
        });
        expect(await get(900_000_011)).toMatchObject({
          update_required: false,
          update_recommended: true,
        });
        expect(await get(900_000_012)).toMatchObject({
          update_required: false,
          update_recommended: false,
        });
      } finally {
        spy.mockRestore();
      }
    });

    it('an emergency window shows as active with the AR message', async () => {
      const spy = stubKey('maintenance', {
        scheduled: null,
        emergency: {
          id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
          started_at: new Date().toISOString(),
          eta: null,
          message: { en: 'Down', ar: 'متوقف' },
        },
      });
      try {
        const res = await request(h.server).get(
          '/config/client?build=900000012&lang=ar',
        );
        expect(res.body.data.maintenance).toMatchObject({
          phase: 'active',
          kind: 'emergency',
          message: 'متوقف',
        });
        expect(res.body.data.client.under_maintenance).toBe(true);
      } finally {
        spy.mockRestore();
      }
    });

    it('Phase 1: an EN-only message is served to Arabic clients too', async () => {
      const spy = stubKey('maintenance', {
        banner_lead_s: null,
        scheduled: null,
        emergency: {
          id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
          started_at: new Date().toISOString(),
          eta: null,
          message: { en: 'Down for an upgrade', ar: null },
        },
      });
      try {
        const res = await request(h.server).get(
          '/config/client?build=900000012&lang=ar',
        );
        expect(res.body.data.maintenance.message).toBe('Down for an upgrade');
        expect(res.body.data.client.message).toBe('Down for an upgrade');
      } finally {
        spy.mockRestore();
      }
    });

    it('banner lead time: no banner before start − lead, banner after', async () => {
      const window = (startInMs: number) => ({
        banner_lead_s: 3_600,
        scheduled: {
          id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
          start_at: new Date(Date.now() + startInMs).toISOString(),
          eta: null,
          message: { en: 'Planned upgrade', ar: null },
        },
        emergency: null,
      });
      const get = async () =>
        (await request(h.server).get('/config/client?build=900000012')).body
          .data;
      let spy = stubKey('maintenance', window(2 * 3_600_000));
      try {
        const early = await get();
        expect(early.maintenance.phase).toBe('none');
        expect(early.client.upcoming_maintenance).toBe(false);
      } finally {
        spy.mockRestore();
      }
      spy = stubKey('maintenance', window(30 * 60_000));
      try {
        const due = await get();
        expect(due.maintenance.phase).toBe('scheduled');
        expect(due.client.upcoming_maintenance).toBe(true);
      } finally {
        spy.mockRestore();
      }
    });

    it('BF80: a saved null or 30 days counts as 1 hour (no banner 2 h before)', async () => {
      const window = (lead: number | null) => ({
        banner_lead_s: lead,
        scheduled: {
          id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
          start_at: new Date(Date.now() + 2 * 3_600_000).toISOString(),
          eta: null,
          message: { en: 'Planned upgrade', ar: null },
        },
        emergency: null,
      });
      for (const lead of [null, 30 * 86_400]) {
        const spy = stubKey('maintenance', window(lead));
        try {
          const res = await request(h.server).get(
            '/config/client?build=900000012',
          );
          expect(res.body.data.maintenance.phase).toBe('none');
          expect(res.body.data.client.upcoming_maintenance).toBe(false);
        } finally {
          spy.mockRestore();
        }
      }
    });
  });

  describe('POST /matches/tickets during maintenance (MV-R1)', () => {
    const message = { en: 'Back at 02:00', ar: 'نعود 02:00' };
    const scheduledIn = (ms: number) => ({
      scheduled: {
        id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
        start_at: new Date(Date.now() + ms).toISOString(),
        eta: null,
        message,
      },
      emergency: null,
    });
    const emergency = {
      scheduled: null,
      emergency: {
        id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
        started_at: new Date().toISOString(),
        eta: null,
        message,
      },
    };
    const matchStarts = [
      { mode: 'drift_duel', room_kind: 'auto' },
      { mode: 'elimination', room_kind: 'auto' },
      { mode: 'drift_club', room_kind: 'auto' },
      { mode: 'drift_duel', room_kind: 'custom', room_code: '4821' },
    ];
    const training = { mode: 'training', room_kind: 'solo' };

    /**
     * The gate runs before the play-session check, so an allowed ticket stops
     * at 409 PLAY_SESSION_INVALID (unknown session): nothing is written.
     */
    const post = (over: Record<string, unknown>) =>
      request(h.server)
        .post('/matches/tickets')
        .set(h.authHeader(player.accessToken))
        .send({
          request_id: randomUUID(),
          play_session_id: '01JAB3P0000000000000000000',
          client_build: 120,
          ...(over.room_kind === 'solo'
            ? {}
            : { fusion_session: `e2e-${randomUUID()}` }),
          ...over,
        });

    async function expectPaused(over: Record<string, unknown>) {
      const res = await post(over);
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({
        code: 'MAINTENANCE',
        message: 'Back at 02:00',
      });
    }

    async function expectOpen(over: Record<string, unknown>) {
      const res = await post(over);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PLAY_SESSION_INVALID');
    }

    it('scheduled (1 h out): every mode is open', async () => {
      const spy = stubKey('maintenance', scheduledIn(3_600_000));
      try {
        for (const body of [...matchStarts, training]) await expectOpen(body);
      } finally {
        spy.mockRestore();
      }
    });

    it('warning (4 min out): Duel / Elimination / Club / Custom get 503; Training is open', async () => {
      const spy = stubKey('maintenance', scheduledIn(240_000));
      try {
        for (const body of matchStarts) await expectPaused(body);
        await expectOpen(training);
      } finally {
        spy.mockRestore();
      }
    });

    it('active (emergency): matches get 503; Training is open', async () => {
      const spy = stubKey('maintenance', emergency);
      try {
        for (const body of matchStarts) await expectPaused(body);
        await expectOpen(training);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('admin editor API (MV-R14)', () => {
    it('401 without a token, 403 for a player', async () => {
      const anon = await request(h.server)
        .patch('/config/admin/version-policy')
        .send({ latest: 5 });
      expect(anon.status).toBe(401);
      const asPlayer = await request(h.server)
        .post('/config/admin/maintenance/emergency')
        .set(h.authHeader(player.accessToken))
        .send({ message: { en: 'x', ar: 'y' } });
      expect(asPlayer.status).toBe(403);
    });

    it('400 for an invalid body (nothing written)', async () => {
      const before = (await config.getActive('maintenance', { fresh: true }))
        .version;
      const res = await request(h.server)
        .post('/config/admin/maintenance/schedule')
        .set(h.authHeader(admin.accessToken))
        .send({ start_at: 'tomorrow', message: { en: 'x' } });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_BODY');
      expect(
        (await config.getActive('maintenance', { fresh: true })).version,
      ).toBe(before);
    });

    it('GET app-status returns both keys', async () => {
      const res = await request(h.server)
        .get('/config/admin/app-status')
        .set(h.authHeader(admin.accessToken));
      expect(res.status).toBe(200);
      expect(res.body.data.version_policy.payload).toHaveProperty('msv');
      expect(res.body.data.maintenance.state).toHaveProperty('phase');
    });

    it('a store-URL edit is a new audited version, then restored', async () => {
      const before = await config.getActive('version_policy', { fresh: true });
      const url = 'https://example.test/e2e-store';
      try {
        const res = await request(h.server)
          .patch('/config/admin/version-policy')
          .set(h.authHeader(admin.accessToken))
          .send({ store_urls: { ios: url }, reason: 'e2e app-status' });
        expect(res.status).toBe(200);
        expect(res.body.data.store_urls.ios).toBe(url);

        const after = await config.getActive('version_policy', { fresh: true });
        expect(after.version).toBeGreaterThan(before.version);
        expect(after.payload.msv).toBe(before.payload.msv);

        const auditRow = await h.connection
          .collection('admin_audit_log')
          .findOne(
            { target: 'config:version_policy', reason: 'e2e app-status' },
            { sort: { _id: -1 } },
          );
        expect(auditRow).toBeTruthy();
      } finally {
        if (before.version > 0) {
          await config.activate('version_policy', before.version, {
            reason: 'e2e app-status: restore',
          });
        }
      }
      const restored = await config.getActive('version_policy', {
        fresh: true,
      });
      expect(restored.payload.store_urls.ios).toBe(
        before.payload.store_urls.ios,
      );
    });
  });
});
