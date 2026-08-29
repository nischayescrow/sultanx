/**
 * Verifies inactive/missing challenges are skipped (no 404) across:
 * - GET /challenge/all
 * - GET /score-config/findall + find/:id
 * - PATCH /match-player-data/update (settle with microChlWon)
 *
 * Run: npm run test:e2e -- --testPathPatterns=challenge-disabled
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';

const FREE_TO_PLAY = 'FreeToPlay';

describe('Disabled challenge APIs (e2e)', () => {
  let h: E2eHarness;
  let session: GuestSession;
  let freeToPlayModeId: string | undefined;
  let scoreConfigId: string | undefined;
  let disabledChallenge: {
    _id: string;
    code: string;
    previousStatus: string;
  } | null = null;
  let activeChallengeCode: string | undefined;
  let matchId: string | undefined;

  beforeAll(async () => {
    h = await createE2eHarness();
    session = await h.auth('chl-disabled');

    const modeDoc = await h.connection
      .collection('gameModes')
      .findOne({ identity: FREE_TO_PLAY });
    freeToPlayModeId = modeDoc?._id ? String(modeDoc._id) : undefined;

    const scoreDoc = freeToPlayModeId
      ? await h.connection.collection('scoreConfigs').findOne({
          gameMode: new Types.ObjectId(freeToPlayModeId),
          status: 'active',
        })
      : null;
    scoreConfigId = scoreDoc?._id ? String(scoreDoc._id) : undefined;

    const activeChallenges = await h.connection
      .collection('challenges')
      .find({ status: 'active' })
      .sort({ code: 1 })
      .limit(5)
      .toArray();

    if (activeChallenges.length >= 1) {
      const toDisable = activeChallenges[0];
      disabledChallenge = {
        _id: String(toDisable._id),
        code: String(toDisable.code),
        previousStatus: String(toDisable.status),
      };
      activeChallengeCode =
        activeChallenges.length >= 2
          ? String(activeChallenges[1].code)
          : String(activeChallenges[0].code);

      // Ensure clean slate if a prior run left this challenge inactive.
      await h.connection.collection('challenges').updateOne(
        { _id: new Types.ObjectId(disabledChallenge._id) },
        { $set: { status: 'active' } },
      );
    }
  }, 120000);

  beforeEach(async () => {
    await flushChallengeCaches();
  });

  afterAll(async () => {
    if (disabledChallenge) {
      await h.connection.collection('challenges').updateOne(
        { _id: new Types.ObjectId(disabledChallenge._id) },
        { $set: { status: disabledChallenge.previousStatus } },
      );
    }
    await closeHarness(h);
  }, 120000);

  async function flushChallengeCaches(): Promise<void> {
    if (freeToPlayModeId) {
      await h.redis.del(`scoreConfig:active:${freeToPlayModeId}`);
    }
    if (disabledChallenge) {
      await h.redis.del(`challenge:${disabledChallenge._id}`);
    }
    await h.redis.del('challenge:list:active:v2:lang:en');
    await h.redis.del('challenge:list:active:v2:lang:ar');
  }

  it('has seed data (FreeToPlay mode + active challenge)', () => {
    expect(freeToPlayModeId).toBeDefined();
    expect(disabledChallenge).toBeTruthy();
    expect(activeChallengeCode).toBeDefined();
  });

  it('GET /challenge/all returns active challenges before disable', async () => {
    const res = await request(h.server)
      .get('/challenge/all')
      .set(h.authHeader(session.accessToken));

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body?.challenges)).toBe(true);
    expect(
      res.body.challenges.some(
        (c: { code: string }) => c.code === disabledChallenge!.code,
      ),
    ).toBe(true);
  });

  it('GET /score-config/findall and find/:id succeed before disable', async () => {
    const list = await request(h.server)
      .get('/score-config/findall')
      .query({ limit: 20, page: 0 })
      .set(h.authHeader(session.accessToken));
    expect(list.status).toBe(200);
    expect(Array.isArray(list.body?.data)).toBe(true);

    if (scoreConfigId) {
      const byId = await request(h.server)
        .get(`/score-config/find/${scoreConfigId}`)
        .set(h.authHeader(session.accessToken));
      expect(byId.status).toBe(200);
      expect(byId.body?.data).toBeDefined();
    }
  });

  it('disables one challenge and clears caches', async () => {
    await h.connection.collection('challenges').updateOne(
      { _id: new Types.ObjectId(disabledChallenge!._id) },
      { $set: { status: 'inactive' } },
    );
    await flushChallengeCaches();
  });

  it('GET /challenge/all omits disabled challenge', async () => {
    const res = await request(h.server)
      .get('/challenge/all')
      .set(h.authHeader(session.accessToken));

    expect(res.status).toBe(200);
    expect(
      res.body.challenges.some(
        (c: { code: string }) => c.code === disabledChallenge!.code,
      ),
    ).toBe(false);
  });

  it('GET /score-config/findall and find/:id still succeed after disable', async () => {
    const list = await request(h.server)
      .get('/score-config/findall')
      .query({ limit: 20, page: 0 })
      .set(h.authHeader(session.accessToken));
    expect(list.status).toBe(200);

    if (scoreConfigId) {
      const byId = await request(h.server)
        .get(`/score-config/find/${scoreConfigId}`)
        .set(h.authHeader(session.accessToken));
      expect(byId.status).toBe(200);
    }
  });

  it('PATCH /match-player-data/update settles with mixed microChlWon (no 404)', async () => {
    expect(freeToPlayModeId).toBeDefined();

    const roomId = h.cleanup.makeRoomId('chl-disabled-settle');
    const create = await request(h.server)
      .post('/match-history/create')
      .set(h.authHeader(session.accessToken))
      .send({
        room_id: roomId,
        game_mode: freeToPlayModeId,
        started_at: new Date().toISOString(),
        room_type: 0,
        isPrivateRoom: false,
      });

    expect([200, 201]).toContain(create.status);
    matchId = create.body?.match_id ? String(create.body.match_id) : undefined;
    expect(matchId).toBeDefined();
    if (matchId) h.cleanup.trackMatch(matchId);

    const settle = await request(h.server)
      .patch('/match-player-data/update')
      .set(h.authHeader(session.accessToken))
      .send({
        match_id: matchId,
        position: 1,
        drift_score: 1200,
        peak_drift_speed: 140,
        longest_drift_time: 8,
        finish_time: 90,
        microChlWon: [
          { challenge_code: disabledChallenge!.code, challenge_position: 1 },
          { challenge_code: activeChallengeCode!, challenge_position: 2 },
        ],
      });

    expect(settle.status).toBe(200);
    expect(settle.body?.message).toBe('Match settled successfully');
    expect(settle.body?.scoreBoard).toBeDefined();
    expect(settle.body.scoreBoard.total_xp).toBeGreaterThanOrEqual(0);
  });
});
