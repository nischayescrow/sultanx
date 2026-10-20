/**
 * P1 T37 on the full AppModule: `GET /config/experiments` serves the signed-in
 * user's server-side assignment from the active `ab` key. Bucketing, weights,
 * blocked keys and the soft-launch rule are unit-tested in ab.service.spec.
 * This suite writes no experiment to the shared dev DB.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=ab-experiments
 */
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
} from './utils/e2e-harness';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { assignUser, AbService } from '../src/modules/config/ab.service';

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
      assignUser(active.payload, active.version, mongoId, {
        minor: null,
        softLaunch,
      }),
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
});
