/**
 * P1 T37 on the full AppModule: `GET /config/experiments` serves the signed-in
 * user's server-side assignment from the active `ab` key. Bucketing, weights,
 * blocked keys and the soft-launch rule are unit-tested in ab.service.spec.
 * This suite writes no experiment to the shared dev DB.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=ab-experiments
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
} from './utils/e2e-harness';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { assignUser, AbService } from '../src/modules/config/ab.service';
import { AnalyticsExposureService } from '../src/modules/analytics/analytics-exposure.service';
import type { ExposureReport } from '../src/modules/analytics/ab-exposure-report';
import { UserRole } from '../src/modules/user/schemas/user.schema';

describe('GET /config/experiments (e2e)', () => {
  let h: E2eHarness;

  beforeAll(async () => {
    h = await createE2eHarness();
  }, 120000);

  afterAll(async () => {
    if (h) await closeHarness(h);
  });

  it('needs a signed-in user', async () => {
    const res = await request(h.server).get('/config/experiments');
    expect(res.status).toBe(401);
  });

  it('returns the assignment computed from the active ab key', async () => {
    const s = await h.auth('ab-config');
    const link = await h.connection
      .collection('userAuthProviders')
      .findOne({ authType: 3, authId: s.authId });
    const mongoId = String(link?.userId);
    h.cleanup.trackUser(mongoId);

    const res = await request(h.server)
      .get('/config/experiments')
      .set(h.authHeader(s.accessToken));
    expect(res.status).toBe(200);

    const active = await h.app.get(RemoteConfigService).getActive('ab');
    const softLaunch = h.app.get(AbService).softLaunch();
    expect(res.body.data).toEqual(
      assignUser(active.payload, active.version, mongoId, { softLaunch }),
    );
    expect(res.body.data.registry_version).toBeGreaterThanOrEqual(1);
    expect(typeof res.body.data.holdout).toBe('boolean');
  });

  it('ignores any variant the client tries to pick', async () => {
    const s = await h.auth('ab-spoof');
    const link = await h.connection
      .collection('userAuthProviders')
      .findOne({ authType: 3, authId: s.authId });
    h.cleanup.trackUser(String(link?.userId));
    const plain = await request(h.server)
      .get('/config/experiments')
      .set(h.authHeader(s.accessToken));
    const spoofed = await request(h.server)
      .get('/config/experiments?variant=B&exp_id=EX-007')
      .set(h.authHeader(s.accessToken));
    expect(spoofed.status).toBe(200);
    expect(spoofed.body).toEqual(plain.body);
  });
  describe('GET /analytics/admin/ab-exposures (M26 ADM-33 / 35)', () => {
    const read = (token?: string) => {
      const req = request(h.server).get('/analytics/admin/ab-exposures');
      return token ? req.set(h.authHeader(token)) : req;
    };
    const mongoIdOf = async (authId: string) => {
      const link = await h.connection
        .collection('userAuthProviders')
        .findOne({ authType: 3, authId });
      const id = String(link?.userId);
      h.cleanup.trackUser(id);
      return id;
    };

    it('players get 403; Live Ops reads one row per registry experiment', async () => {
      const player = await h.auth('ab-exp-player');
      await mongoIdOf(player.authId);
      expect((await read(player.accessToken)).status).toBe(403);

      const ops = await h.auth('ab-exp-liveops');
      const opsId = await mongoIdOf(ops.authId);
      await h.connection
        .collection('users')
        .updateOne(
          { _id: new Types.ObjectId(opsId) },
          { $set: { role: UserRole.LIVE_OPS } },
        );
      const res = await read(ops.accessToken);
      expect(res.status).toBe(200);
      const data = res.body.data as ExposureReport;
      expect(data.days).toHaveLength(7);
      const active = await h.app.get(RemoteConfigService).getActive('ab');
      expect(data.experiments.map((e) => e.exp_id)).toEqual(
        active.payload.experiments.map((e) => e.exp_id),
      );
      for (const e of data.experiments) {
        expect(e.total).toBe(e.variants.reduce((a, v) => a + v.exposed, 0));
        if (e.srm) expect(e.srm.fail).toBe(e.srm.p < 0.001);
      }
    });

    it('counts a new EV-039 exposure once, in the column for today', async () => {
      const active = await h.app.get(RemoteConfigService).getActive('ab');
      const exp = active.payload.experiments[0];
      if (!exp) return; // Empty registry on this DB: nothing to count.
      const ops = await h.auth('ab-exp-liveops2');
      const opsId = await mongoIdOf(ops.authId);
      await h.connection
        .collection('users')
        .updateOne(
          { _id: new Types.ObjectId(opsId) },
          { $set: { role: UserRole.LIVE_OPS } },
        );
      const captain = await h.auth('ab-exp-captain');
      const captainId = await mongoIdOf(captain.authId);
      const variant = exp.variants[0].id;
      const row = (d: ExposureReport) =>
        d.experiments
          .find((e) => e.exp_id === exp.exp_id)!
          .variants.find((v) => v.id === variant)!;
      try {
        const before = row((await read(ops.accessToken)).body.data);
        const exposure = h.app.get(AnalyticsExposureService);
        expect(await exposure.exposeOnce(captainId, exp.exp_id, variant)).toBe(
          true,
        );
        expect(await exposure.exposeOnce(captainId, exp.exp_id, variant)).toBe(
          false,
        );
        const after = row((await read(ops.accessToken)).body.data);
        expect(after.exposed).toBe(before.exposed + 1);
        expect(after.daily[6]).toBe(before.daily[6] + 1);
      } finally {
        await h.connection
          .collection('analytics_users')
          .deleteOne({ userId: new Types.ObjectId(captainId) });
      }
    });
  });

  /**
   * M26 §65 M2: the governance collections. Read routes merge them with the
   * `ab` registry; writes follow ab_roles (default ADMIN + LEAD), so Live Ops
   * is refused before anything is stored. Nothing is written to the DB here
   * apart from the audit rows, which are removed.
   */
  describe('ab/admin governance (M26 §65 M2)', () => {
    it('Live Ops reads the registry view, the decision log and the GDD auto-stop sheet; writes are refused', async () => {
      const ops = await h.auth('ab-gov-liveops');
      h.cleanup.trackUser(ops.mongoId);
      const opsId = new Types.ObjectId(ops.mongoId);
      await h.connection
        .collection('users')
        .updateOne({ _id: opsId }, { $set: { role: UserRole.LIVE_OPS } });
      const auth = h.authHeader(ops.accessToken);
      const specsBefore = await h.connection
        .collection('experiments')
        .countDocuments();
      try {
        const list = await request(h.server)
          .get('/ab/admin/experiments')
          .set(auth);
        expect(list.status).toBe(200);
        const active = await h.app.get(RemoteConfigService).getActive('ab');
        expect(
          (list.body.data.experiments as Array<{ exp_id: string }>).map(
            (e) => e.exp_id,
          ),
        ).toEqual(active.payload.experiments.map((e) => e.exp_id));

        const rules = await request(h.server)
          .get('/ab/admin/autostop-rules')
          .set(auth);
        expect(rules.status).toBe(200);
        expect(rules.body.data).toHaveLength(10);
        expect(rules.body.data[0]).toMatchObject({ rule_id: 'srm' });

        expect(
          (await request(h.server).get('/ab/admin/decisions').set(auth)).status,
        ).toBe(200);

        const spec = await request(h.server)
          .put('/ab/admin/experiments/EX-999/spec')
          .set(auth)
          .send({
            hypothesis: { if: 'a', then: 'b', because: 'c' },
            system: 'Lobby',
            primary_metric_id: 'MT-01',
            guardrail_ids: [],
            decision_rule: 'x',
            exposure_event: null,
            owner: null,
            planned_start: null,
            planned_end: null,
            sample_size: null,
            variants: [],
          });
        expect(spec.status).toBe(403);
        expect(spec.body.code).toBe('AB_ROLE_DENIED');

        const verdict = await request(h.server)
          .post('/ab/admin/experiments/EX-999/approvals')
          .set(auth)
          .send({ decision: 'approve', comment: '' });
        expect(verdict.status).toBe(403);

        expect(
          await h.connection.collection('experiments').countDocuments(),
        ).toBe(specsBefore);
      } finally {
        await h.connection
          .collection('admin_audit_log')
          .deleteMany({ actorId: opsId })
          .catch(() => undefined);
      }
    });
  });

  describe('BF26 client exposure points (POST /analytics/exposure)', () => {
    it('needs a signed-in user', async () => {
      expect(
        (
          await request(h.server)
            .post('/analytics/exposure')
            .send({ exp_id: 'EX-002' })
        ).status,
      ).toBe(401);
      expect((await request(h.server).get('/analytics/exposures')).status).toBe(
        401,
      );
    });

    it('takes an experiment id only; refuses unknown or server-exposed tests', async () => {
      const s = await h.auth('ab-client-exposure');
      const link = await h.connection
        .collection('userAuthProviders')
        .findOne({ authType: 3, authId: s.authId });
      h.cleanup.trackUser(String(link?.userId));
      const post = (body: object) =>
        request(h.server)
          .post('/analytics/exposure')
          .set(h.authHeader(s.accessToken))
          .send(body);
      expect((await post({ exp_id: 'nope' })).status).toBe(400);
      const unknown = await post({ exp_id: 'EX-999' });
      expect(unknown.status).toBe(400);
      expect(unknown.body.code).toBe('AB_NOT_CLIENT_EXPOSED');
      const mine = await request(h.server)
        .get('/analytics/exposures')
        .set(h.authHeader(s.accessToken));
      expect(mine.status).toBe(200);
      expect(mine.body.data).toEqual({ exposures: [], ab_group: null });
    });
  });
});
