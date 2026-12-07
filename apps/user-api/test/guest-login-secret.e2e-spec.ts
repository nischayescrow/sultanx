/**
 * P0 guest login hardening: server-issued guest id + secret, legacy auth_id-only path.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=guest-login-secret
 */
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
} from './utils/e2e-harness';

describe('Guest login secret (e2e)', () => {
  let h: E2eHarness;
  const createdAuthIds: string[] = [];

  const login = (body: Record<string, unknown>) =>
    request(h.server).post('/auth/login/guest').send(body);

  beforeAll(async () => {
    h = await createE2eHarness();
  }, 120000);

  afterAll(async () => {
    const links = await h.connection
      .collection('userAuthProviders')
      .find({ authType: 3, authId: { $in: createdAuthIds } })
      .toArray();
    const userIds = links.map((l) => l.userId);
    await h.connection
      .collection('userAuthProviders')
      .deleteMany({ authType: 3, authId: { $in: createdAuthIds } });
    await h.connection
      .collection('users')
      .deleteMany({ _id: { $in: userIds } });
    await closeHarness(h);
  });

  it('issues guest_id + guest_secret when no auth_id is sent', async () => {
    const res = await login({ primaryPlatform: 0 });
    expect(res.status).toBe(200);
    expect(typeof res.body.guest_id).toBe('string');
    expect(typeof res.body.guest_secret).toBe('string');
    createdAuthIds.push(res.body.guest_id);

    const link = await h.connection
      .collection('userAuthProviders')
      .findOne({ authType: 3, authId: res.body.guest_id });
    expect(link?.metaData?.secretHash).toBeDefined();
    expect(link?.metaData?.secretHash).not.toBe(res.body.guest_secret);
  });

  it('accepts the right secret and rejects a wrong or missing one', async () => {
    const first = await login({ primaryPlatform: 0 });
    const { guest_id, guest_secret } = first.body;
    createdAuthIds.push(guest_id);

    const ok = await login({ auth_id: guest_id, guest_secret });
    expect(ok.status).toBe(200);
    expect(ok.body.guest_secret).toBeUndefined();
    expect(ok.body.data.id).toBe(first.body.data.id);

    const wrong = await login({ auth_id: guest_id, guest_secret: 'nope' });
    expect(wrong.status).toBe(401);

    const missing = await login({ auth_id: guest_id });
    expect(missing.status).toBe(401);
  });

  it('legacy auth_id-only login works until the account claims a secret', async () => {
    const authId = `e2e-legacy-${Date.now()}`;
    createdAuthIds.push(authId);

    const legacy = await login({ auth_id: authId });
    expect(legacy.status).toBe(200);
    expect(legacy.body.guest_secret).toBeUndefined();

    const claim = await login({ auth_id: authId, claim_secret: true });
    expect(claim.status).toBe(200);
    expect(typeof claim.body.guest_secret).toBe('string');

    const legacyAfterClaim = await login({ auth_id: authId });
    expect(legacyAfterClaim.status).toBe(401);

    const withSecret = await login({
      auth_id: authId,
      guest_secret: claim.body.guest_secret,
    });
    expect(withSecret.status).toBe(200);
  });

  it('rejects an unknown auth_id with a secret', async () => {
    const res = await login({
      auth_id: `e2e-unknown-${Date.now()}`,
      guest_secret: 'x',
    });
    expect(res.status).toBe(401);
  });
});
