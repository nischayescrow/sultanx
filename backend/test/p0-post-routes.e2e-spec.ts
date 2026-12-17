/**
 * P0.2.7.2 / P0.2.7.4 on the full AppModule (dev Mongo + Redis):
 * - POST twins of the state-changing GETs work, and the GETs still work
 *   for the shipped Unity client.
 * - `POST /missions/claim` and `isBumper` are validated; `user/search`
 *   accepts the shipped client's `limit=20}` and bounds the paging.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=p0-post-routes
 */
import request from 'supertest';
import { AuthService } from '../src/modules/auth/auth.service';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';

describe('P0 POST twins + input validation (e2e)', () => {
  let h: E2eHarness;

  /** Guest login + Mongo id tracking (session.userId is the public playerId). */
  const login = async (label: string): Promise<GuestSession> => {
    const s = await h.auth(label);
    const link = await h.connection
      .collection('userAuthProviders')
      .findOne({ authType: 3, authId: s.authId });
    if (link?.userId) h.cleanup.trackUser(String(link.userId));
    return s;
  };

  beforeAll(async () => {
    h = await createE2eHarness();
  }, 120000);

  afterAll(async () => {
    if (h) await closeHarness(h);
  });

  describe('auth', () => {
    it('POST /auth/refresh rotates the tokens; the rotated-out token works on GET only inside the BF49 grace window', async () => {
      const s = await login('post-refresh');
      const res = await request(h.server)
        .post('/auth/refresh')
        .set(h.authHeader(s.refreshToken));
      expect(res.status).toBe(200);
      expect(typeof res.body.access_token).toBe('string');
      expect(typeof res.body.refresh_token).toBe('string');

      // BF49 (TC-219): the token before the last rotation still rotates for
      // REFRESH_REUSE_GRACE_MS (the phone never saved the new pair)
      const replay = await request(h.server)
        .get('/auth/refresh')
        .set(h.authHeader(s.refreshToken));
      expect(replay.status).toBe(200);
      expect(typeof replay.body.refresh_token).toBe('string');

      // the pair that replay replaced is neither the current nor the previous
      // token: refused, session kept
      const skipped = await request(h.server)
        .post('/auth/refresh')
        .set(h.authHeader(res.body.refresh_token as string));
      expect(skipped.status).toBe(401);

      // after the grace window the rotated-out token is refused, as before
      const grace = h.app.get(AuthService).REFRESH_REUSE_GRACE_MS;
      await h.redis.hset(`sessions:${s.mongoId}`, {
        rotatedAt: Date.now() - grace - 1,
      });
      const late = await request(h.server)
        .get('/auth/refresh')
        .set(h.authHeader(s.refreshToken));
      expect(late.status).toBe(401);

      const legacy = await request(h.server)
        .get('/auth/refresh')
        .set(h.authHeader(replay.body.refresh_token as string));
      expect(legacy.status).toBe(200);
    });

    it('POST /auth/refresh without a token is 401', async () => {
      const res = await request(h.server).post('/auth/refresh');
      expect(res.status).toBe(401);
    });

    it('POST /auth/logout ends the session', async () => {
      const s = await login('post-logout');
      const logout = await request(h.server)
        .post('/auth/logout')
        .set(h.authHeader(s.accessToken));
      expect(logout.status).toBe(200);
      const after = await request(h.server)
        .get('/reward/reward-progress')
        .set(h.authHeader(s.accessToken));
      expect(after.status).toBe(401);
    });
  });

  describe('daily reward claim', () => {
    let s: GuestSession;
    beforeAll(async () => {
      s = await login('post-claim');
    });

    it('POST /reward/claim reaches the claim (200, or 400 when not claimable)', async () => {
      const res = await request(h.server)
        .post('/reward/claim')
        .set(h.authHeader(s.accessToken))
        .send({ isBumper: false });
      expect([200, 400]).toContain(res.status);
      if (res.status === 400) {
        expect(JSON.stringify(res.body)).not.toMatch(/isBumper must/);
      }
    });

    it('GET /reward/claim?isBumper=false still works for the shipped client', async () => {
      const res = await request(h.server)
        .get('/reward/claim?isBumper=false')
        .set(h.authHeader(s.accessToken));
      expect([200, 400]).toContain(res.status);
      expect(JSON.stringify(res.body)).not.toMatch(/isBumper must/);
    });

    it('a non-boolean isBumper is 400 on both forms', async () => {
      const get = await request(h.server)
        .get('/reward/claim?isBumper=yes')
        .set(h.authHeader(s.accessToken));
      const post = await request(h.server)
        .post('/reward/claim')
        .set(h.authHeader(s.accessToken))
        .send({ isBumper: 1 });
      for (const res of [get, post]) {
        expect(res.status).toBe(400);
        expect(JSON.stringify(res.body)).toMatch(/isBumper/);
      }
    });
  });

  describe('friend remove', () => {
    it('POST and GET reach the service (unknown friend → service 404)', async () => {
      const s = await login('post-unfriend');
      const post = await request(h.server)
        .post('/friend-req/friend/remove/0000000000')
        .set(h.authHeader(s.accessToken));
      const get = await request(h.server)
        .get('/friend-req/friend/remove/0000000000')
        .set(h.authHeader(s.accessToken));
      // M10: the legacy route runs FriendsService.remove (code NOT_FRIENDS).
      for (const res of [post, get]) {
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('NOT_FRIENDS');
        expect(res.body.message).toBe('Not friends.');
      }
    });
  });

  describe('input validation', () => {
    let s: GuestSession;
    beforeAll(async () => {
      s = await login('validation');
    });

    it('POST /missions/claim rejects a bad or extra body field', async () => {
      for (const body of [
        {},
        { missionId: 'abc' },
        { missionId: 1, extra: 1 },
      ]) {
        const res = await request(h.server)
          .post('/missions/claim')
          .set(h.authHeader(s.accessToken))
          .send(body);
        expect(res.status).toBe(400);
      }
    });

    it('GET /user/search keeps the shipped client working and bounds paging', async () => {
      const shipped = await request(h.server)
        .get('/user/search?text=zz-no-such-captain&limit=20}&page=1')
        .set(h.authHeader(s.accessToken));
      expect(shipped.status).toBe(200);
      expect(shipped.body).toMatchObject({ limit: 100, page: 1 });

      const huge = await request(h.server)
        .get('/user/search?text=a&limit=100000&page=99999')
        .set(h.authHeader(s.accessToken));
      expect(huge.status).toBe(200);
      expect(huge.body).toMatchObject({ limit: 100, page: 100 });
    });

    it('replies carry the security headers', async () => {
      const res = await request(h.server)
        .get('/reward/reward-progress')
        .set(h.authHeader(s.accessToken));
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
    });
  });
});
