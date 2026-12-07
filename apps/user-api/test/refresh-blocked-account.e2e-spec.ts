/**
 * APP-12: a captain blocked while their session is live (DB edit, no admin
 * revoke) is refused at the next refresh with 400 ACCOUNT_NOT_ACTIVE, the
 * session is revoked, and guarded routes then answer 401.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=refresh-blocked-account --testPathIgnorePatterns=prod-live-api
 */
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
} from './utils/e2e-harness';
import { Types } from 'mongoose';
import request from 'supertest';
import { UserAccStatus } from '../src/modules/user/schemas/user.schema';

describe('refresh refuses a blocked account (e2e)', () => {
  let h: E2eHarness;

  async function setAccStatus(
    mongoId: string,
    accStatus: UserAccStatus,
  ): Promise<void> {
    await h.connection
      .collection('users')
      .updateOne({ _id: new Types.ObjectId(mongoId) }, { $set: { accStatus } });
    // Mirror the admin write: drop cached user docs.
    await Promise.all([
      h.redis.del(`userData:${mongoId}:canonical`),
      h.redis.delPattern(`userData:${mongoId}:full:*`),
      h.redis.delPattern(`userData:${mongoId}:user:*`),
    ]);
  }

  beforeAll(async () => {
    h = await createE2eHarness();
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  });

  it('ACTIVE refreshes; BLOCKED gets 400 ACCOUNT_NOT_ACTIVE and loses the session', async () => {
    const s = await h.auth('refresh-blocked');

    const ok = await request(h.server)
      .post('/auth/refresh')
      .set(h.authHeader(s.refreshToken));
    expect(ok.status).toBe(200);
    const refreshToken = ok.body.refresh_token as string;
    const accessToken = ok.body.access_token as string;
    expect(refreshToken).toBeTruthy();

    // Blocked behind the session's back: the session key is still there.
    await setAccStatus(s.mongoId, UserAccStatus.BLOCKED);
    expect(await h.redis.hgetall(`sessions:${s.mongoId}`)).toMatchObject({
      user_id: s.mongoId,
    });

    const refused = await request(h.server)
      .post('/auth/refresh')
      .set(h.authHeader(refreshToken));
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({
      code: 'ACCOUNT_NOT_ACTIVE',
      message: 'User account is not active',
    });
    expect(refused.body.access_token).toBeUndefined();

    // Session revoked: guarded routes and a second refresh are refused.
    const guarded = await request(h.server)
      .get('/user/find')
      .set(h.authHeader(accessToken));
    expect(guarded.status).toBe(401);

    const again = await request(h.server)
      .post('/auth/refresh')
      .set(h.authHeader(refreshToken));
    expect(again.status).toBe(401);

    // Sign-in keeps its existing wording, so the client lands on APP-12.
    const login = await request(h.server)
      .post('/auth/login/guest')
      .send({ auth_id: s.authId, primaryPlatform: 0 });
    expect(login.status).toBe(400);
    expect(JSON.stringify(login.body)).toContain('User account is not active');
  }, 60000);
});
