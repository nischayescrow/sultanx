/**
 * M02 (Delta B12): server `completedMatches` counter and the guest link prompt (APP-11).
 * Authentication R5: guests see the prompt after their 10th completed match; it shows once.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=guest-link-prompt --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { UserService } from '../src/modules/user/user.service';

describe('Guest link prompt + completedMatches (e2e)', () => {
  let h: E2eHarness;
  let users: UserService;
  let freeToPlayModeId: string | undefined;

  const find = async (s: GuestSession) => {
    const res = await request(h.server)
      .get('/user/find')
      .set(h.authHeader(s.accessToken));
    expect(res.status).toBe(200);
    return res.body.data as {
      completedMatches: number;
      accountLinked: boolean;
      showLinkPrompt: boolean;
    };
  };

  /** Test fixture: sets the counter directly, then drops the cached profile. */
  const setCompletedMatches = async (s: GuestSession, n: number) => {
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(s.mongoId) },
        { $set: { completedMatches: n } },
      );
    await users.invalidateProfileCaches(s.mongoId);
  };

  const createMatch = async (s: GuestSession) => {
    const create = await request(h.server)
      .post('/match-history/create')
      .set(h.authHeader(s.accessToken))
      .send({
        room_id: h.cleanup.makeRoomId(
          `link-prompt-${Math.random().toString(36).slice(2, 10)}`,
        ),
        game_mode: freeToPlayModeId,
        started_at: new Date().toISOString(),
        room_type: 0,
        isPrivateRoom: false,
      });
    expect([200, 201]).toContain(create.status);
    const matchId = String(create.body.match_id);
    h.cleanup.trackMatch(matchId);
    return matchId;
  };

  const settle = (s: GuestSession, matchId: string, dnfReason = 0) =>
    request(h.server)
      .patch('/match-player-data/update')
      .set(h.authHeader(s.accessToken))
      .send({
        match_id: matchId,
        position: 1,
        finish_time: 60,
        drift_score: 500,
        peak_drift_speed: 90,
        longest_drift_time: 3,
        dnf_reason: dnfReason,
      });

  beforeAll(async () => {
    h = await createE2eHarness();
    users = h.app.get(UserService);
    const mode = await h.connection
      .collection('gameModes')
      .findOne({ identity: 'FreeToPlay' }, { projection: { _id: 1 } });
    freeToPlayModeId = mode?._id ? String(mode._id) : undefined;
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  }, 120000);

  it('new guest: 0 matches, not linked, no prompt', async () => {
    const guest = await h.auth('link-prompt-new');
    expect(await find(guest)).toMatchObject({
      completedMatches: 0,
      accountLinked: false,
      showLinkPrompt: false,
    });
  });

  it('fields= filter accepts the new keys', async () => {
    const guest = await h.auth('link-prompt-fields');
    const res = await request(h.server)
      .get('/user/find?fields=showLinkPrompt,accountLinked,completedMatches')
      .set(h.authHeader(guest.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      completedMatches: 0,
      accountLinked: false,
      showLinkPrompt: false,
    });
  });

  it('a finished settle counts once; a replayed settle does not double count', async () => {
    if (!freeToPlayModeId) {
      // eslint-disable-next-line no-console
      console.warn('[link-prompt e2e] FreeToPlay mode not seeded — skipped');
      return;
    }
    const guest = await h.auth('link-prompt-settle');
    const matchId = await createMatch(guest);

    const first = await settle(guest, matchId);
    expect(first.status).toBe(200);
    expect(first.body.message).toBe('Match settled successfully');
    expect((await find(guest)).completedMatches).toBe(1);

    const replay = await settle(guest, matchId);
    expect(replay.status).toBe(200);
    expect(replay.body.message).toBe('Match already settled');
    expect((await find(guest)).completedMatches).toBe(1);
  });

  it('the same matchId is counted once even on a second settled row (Training attempts)', async () => {
    const guest = await h.auth('link-prompt-idem');
    const matchId = new Types.ObjectId().toHexString();

    await expect(users.recordCompletedMatch(guest.mongoId, matchId)).resolves.toBe(true);
    await expect(users.recordCompletedMatch(guest.mongoId, matchId)).resolves.toBe(false);
    expect((await find(guest)).completedMatches).toBe(1);
  });

  it.each([
    ['disconnect', 1],
    ['quit', 2],
  ])('a %s does not count', async (_label, dnf) => {
    if (!freeToPlayModeId) return;
    const guest = await h.auth(`link-prompt-dnf-${dnf}`);
    const matchId = await createMatch(guest);

    const res = await settle(guest, matchId, dnf);
    expect(res.status).toBe(200);
    expect((await find(guest)).completedMatches).toBe(0);
  });

  it('guest at 9 → no prompt; 10th completed match → prompt; dismiss → never again', async () => {
    if (!freeToPlayModeId) return;
    const guest = await h.auth('link-prompt-ten');

    await setCompletedMatches(guest, 9);
    expect(await find(guest)).toMatchObject({
      completedMatches: 9,
      showLinkPrompt: false,
    });

    const matchId = await createMatch(guest);
    expect((await settle(guest, matchId)).status).toBe(200);
    expect(await find(guest)).toMatchObject({
      completedMatches: 10,
      accountLinked: false,
      showLinkPrompt: true,
    });

    const dismiss = await request(h.server)
      .post('/user/link-prompt/dismiss')
      .set(h.authHeader(guest.accessToken));
    expect(dismiss.status).toBe(200);
    expect(dismiss.body.data).toEqual({
      completedMatches: 10,
      accountLinked: false,
      showLinkPrompt: false,
    });
    expect((await find(guest)).showLinkPrompt).toBe(false);

    // Idempotent: a second dismiss is still 200 and still false.
    const again = await request(h.server)
      .post('/user/link-prompt/dismiss')
      .set(h.authHeader(guest.accessToken));
    expect(again.status).toBe(200);
    expect(again.body.data.showLinkPrompt).toBe(false);

    // More matches never bring it back.
    await setCompletedMatches(guest, 20);
    expect((await find(guest)).showLinkPrompt).toBe(false);
  });

  it('a linked account never sees the prompt', async () => {
    const guest = await h.auth('link-prompt-linked');
    await h.connection.collection('userAuthProviders').insertOne({
      userId: new Types.ObjectId(guest.mongoId),
      authType: 0, // Google
      authId: `e2e-link-prompt-google-${guest.mongoId}`,
      metaData: {},
      status: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setCompletedMatches(guest, 10);

    expect(await find(guest)).toMatchObject({
      completedMatches: 10,
      accountLinked: true,
      showLinkPrompt: false,
    });
  });

  it('dismiss requires auth', async () => {
    const res = await request(h.server).post('/user/link-prompt/dismiss');
    expect(res.status).toBe(401);
  });
});
