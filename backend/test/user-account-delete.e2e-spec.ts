/**
 * Account deletion purge flow:
 * 1) Successful end-to-end purge (incl. play sessions and daily cap
 *    counters); Legal Rule 3 anonymise (leaderboard rows and Match History
 *    stay as "Deleted Captain")
 * 2) Artificial mid-purge failure → resume remaining steps on retry
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand --testPathPatterns=user-account-delete
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
} from './utils/e2e-harness';
import { UserTaskService } from '../src/modules/tasks/jobs/user-task.service';
import { MatchHistoryService } from '../src/modules/match-history/match-history.service';
import { DeleteAccReqStatus } from '../src/modules/delete-acc-req/schema/delete-acc-req.schema';
import { UserAccStatus } from '../src/modules/user/schemas/user.schema';
import { USER_PURGE_STEPS } from '../src/modules/user/user.service';

function mongoIdFromJwt(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

describe('User account delete purge (e2e)', () => {
  let h: E2eHarness;
  let userTask: UserTaskService;
  let matchHistory: MatchHistoryService;

  beforeAll(async () => {
    h = await createE2eHarness();
    userTask = h.app.get(UserTaskService);
    matchHistory = h.app.get(MatchHistoryService);
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  }, 120000);

  async function guestWithMongoId(label: string) {
    const session = await h.auth(label);
    const mongoId = mongoIdFromJwt(session.accessToken);
    h.cleanup.trackUser(mongoId);
    return { ...session, mongoId };
  }

  async function makeDeleteDue(mongoId: string) {
    await h.connection.collection('account-deletion-requests').updateOne(
      {
        userId: new Types.ObjectId(mongoId),
        status: {
          $in: [DeleteAccReqStatus.PENDING, DeleteAccReqStatus.DELETING],
        },
      },
      { $set: { deleteAt: new Date(0) } },
    );
  }

  async function findDeleteReq(mongoId: string) {
    return h.connection.collection('account-deletion-requests').findOne({
      userId: new Types.ObjectId(mongoId),
    });
  }

  async function findUser(mongoId: string) {
    return h.connection
      .collection('users')
      .findOne({ _id: new Types.ObjectId(mongoId) });
  }

  /** A finished match with the Captain and one other player on the scoreboard. */
  async function seedMatchWith(playerId: string, label: string) {
    const row = (name: string, id: string) => ({
      player_name: name,
      playerId: id,
      drift_score: 100,
      peak_drift_speed: 0,
      longest_drift_time: 0,
      equipped_avatar: 3,
      equipped_avatarFrame: 2,
    });
    const { insertedId } = await h.connection
      .collection('match-history')
      .insertOne({
        roomId: `${h.cleanup.roomIdPrefix}${label}`,
        gameMode: new Types.ObjectId(),
        status: 1,
        scoreboard: [row('pc2_captain', playerId), row('Rival', 'AI')],
      });
    h.cleanup.trackMatch(String(insertedId));
    return insertedId;
  }

  it('success: DELETE /user/delete/me then cron completes full purge', async () => {
    const guest = await guestWithMongoId('pc2_del-ok');
    const matchId = await seedMatchWith(guest.playerId, 'del-ok');
    const boardRows = await h.connection
      .collection('leaderboard')
      .countDocuments({ userId: new Types.ObjectId(guest.mongoId) });
    expect(boardRows).toBeGreaterThan(0);

    // A past Username, released with the account (Authentication Rule 18).
    const oldName = `pc2_old_${guest.mongoId}`;
    await h.connection.collection('user_name_history').insertOne({
      userId: new Types.ObjectId(guest.mongoId),
      name: oldName,
      changedAt: new Date(),
    });

    const delRes = await request(h.server)
      .delete('/user/delete/me')
      .set(h.authHeader(guest.accessToken));

    expect(delRes.status).toBe(200);
    expect(delRes.body?.message).toMatch(/deletion request/i);

    // Still playable until cron — user ACTIVE, request PENDING
    let user = await findUser(guest.mongoId);
    expect(user).toBeTruthy();
    expect(user?.accStatus).toBe(UserAccStatus.ACTIVE);

    let reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.PENDING);

    // Per-user state the `play-sessions` / `daily-counters` steps remove.
    const userOid = new Types.ObjectId(guest.mongoId);
    const now = new Date();
    await h.connection.collection('play_sessions').insertOne({
      _id: `e2e-purge-${guest.mongoId}`,
      userId: userOid,
      open: false,
      openReason: 'cold_start',
      startedAt: now,
      lastSeenAt: now,
      closedAt: now,
      closeReason: 'cold_start',
    });
    await h.connection.collection('daily_counters').insertOne({
      key: 'e2e_purge',
      userId: userOid,
      dayKey: '2026-11-02',
      count: 1,
      createdAt: now,
      updatedAt: now,
    });

    await makeDeleteDue(guest.mongoId);
    await userTask.processPendingAccDeletions();

    reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.COMPLETED);
    expect(reqDoc?.deletedAt).toBeTruthy();
    expect(Array.isArray(reqDoc?.completedSteps)).toBe(true);
    expect(reqDoc?.completedSteps?.length).toBe(USER_PURGE_STEPS.length);

    user = await findUser(guest.mongoId);
    expect(user).toBeNull();

    const providers = await h.connection
      .collection('userAuthProviders')
      .countDocuments({ userId: new Types.ObjectId(guest.mongoId) });
    expect(providers).toBe(0);

    const session = await h.redis.hgetall(`sessions:${guest.mongoId}`);
    expect(!session || Object.keys(session).length === 0).toBe(true);

    expect(
      await h.connection
        .collection('play_sessions')
        .countDocuments({ userId: userOid }),
    ).toBe(0);
    expect(
      await h.connection
        .collection('daily_counters')
        .countDocuments({ userId: userOid }),
    ).toBe(0);

    // Legal Rule 3: leaderboard rows stay, still on the board.
    const kept = await h.connection
      .collection('leaderboard')
      .find({ userId: new Types.ObjectId(guest.mongoId) })
      .toArray();
    expect(kept).toHaveLength(boardRows);
    expect(kept.every((r) => r.eligible === true)).toBe(true);

    // Match History keeps the row without name, id or profile look.
    const match = await h.connection
      .collection('match-history')
      .findOne({ _id: matchId });
    expect(match?.scoreboard).toEqual([
      expect.objectContaining({
        player_name: 'Deleted Captain',
        playerId: '',
        equipped_avatar: 0,
        equipped_avatarFrame: 0,
        deleted: true,
      }),
      expect.objectContaining({ player_name: 'Rival', playerId: 'AI' }),
    ]);
    expect(match?.scoreboard[1].deleted).toBeUndefined();

    // Username and its history are released (Authentication Rule 18).
    const names = await h.connection
      .collection('user_name_history')
      .countDocuments({ userId: new Types.ObjectId(guest.mongoId) });
    expect(names).toBe(0);
    expect(
      await h.connection
        .collection('user_name_history')
        .countDocuments({ name: oldName }),
    ).toBe(0);
  }, 120000);

  it('mid-break: artificial step failure keeps DELETING; retry finishes remaining', async () => {
    const guest = await guestWithMongoId('pc2_del-fail');
    const board = () =>
      h.connection
        .collection('leaderboard')
        .find({ userId: new Types.ObjectId(guest.mongoId) })
        .toArray();
    const boardRows = (await board()).length;
    expect(boardRows).toBeGreaterThan(0);

    const delRes = await request(h.server)
      .delete('/user/delete/me')
      .set(h.authHeader(guest.accessToken));
    expect(delRes.status).toBe(200);

    await makeDeleteDue(guest.mongoId);

    const spy = jest
      .spyOn(matchHistory, 'anonymiseCaptain')
      .mockRejectedValueOnce(new Error('ARTIFICIAL_PURGE_FAIL_match_history'));

    await userTask.processPendingAccDeletions();

    // Freeze due time so the scheduled Interval cannot finish the wipe before asserts.
    await h.connection
      .collection('account-deletion-requests')
      .updateOne(
        { userId: new Types.ObjectId(guest.mongoId) },
        { $set: { deleteAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } },
      );

    let reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.DELETING);
    expect(reqDoc?.lastError).toMatch(/ARTIFICIAL_PURGE_FAIL/i);
    expect(Array.isArray(reqDoc?.completedSteps)).toBe(true);
    expect((reqDoc?.completedSteps as string[]).length).toBeGreaterThan(0);
    expect(reqDoc?.completedSteps).not.toContain('user');
    expect(reqDoc?.completedSteps).not.toContain('match-history');

    // Soft-block already applied; user row still present
    let user = await findUser(guest.mongoId);
    expect(user).toBeTruthy();
    expect(user?.accStatus).toBe(UserAccStatus.BLOCKED);
    // The real name never returns to the board while the purge is stuck.
    expect((await board()).every((r) => r.eligible === false)).toBe(true);
    expect(reqDoc?.completedSteps).not.toContain('leaderboard-unhide');

    const stepsAfterFail = [...(reqDoc?.completedSteps as string[])];

    spy.mockRestore();
    await makeDeleteDue(guest.mongoId);
    await userTask.processPendingAccDeletions();

    reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.COMPLETED);
    expect(reqDoc?.completedSteps).toEqual(
      expect.arrayContaining(stepsAfterFail),
    );
    expect(reqDoc?.completedSteps).toContain('match-history');
    expect(reqDoc?.completedSteps).toContain('user');
    expect(reqDoc?.completedSteps?.length).toBe(USER_PURGE_STEPS.length);

    user = await findUser(guest.mongoId);
    expect(user).toBeNull();
    // Legal Rule 3: back on the board as "Deleted Captain" once the row is gone.
    const kept = await board();
    expect(kept).toHaveLength(boardRows);
    expect(kept.every((r) => r.eligible === true)).toBe(true);
  }, 120000);

  it('BF28 · Legal #3: deleteAt = request + 30 days; signing back in within the grace cancels it', async () => {
    const guest = await guestWithMongoId('bf28-grace');
    const before = Date.now();
    const delRes = await request(h.server)
      .delete('/user/delete/me')
      .set(h.authHeader(guest.accessToken));
    expect(delRes.status).toBe(200);

    let reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.PENDING);
    const DAY = 24 * 60 * 60 * 1000;
    const delay =
      new Date(reqDoc!.deleteAt as Date).getTime() -
      new Date(reqDoc!.requestedAt as Date).getTime();
    expect(delay).toBe(30 * DAY);
    expect(new Date(reqDoc!.deleteAt as Date).getTime()).toBeGreaterThanOrEqual(
      before + 30 * DAY - 1000,
    );

    // The cron leaves it alone inside the grace.
    await userTask.processPendingAccDeletions();
    reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.PENDING);

    // The request signs the Captain out: the old token no longer works, so
    // they cannot keep playing on it and be purged mid-play.
    const stale = await request(h.server)
      .get('/user/find')
      .set(h.authHeader(guest.accessToken));
    expect(stale.status).toBe(401);

    // Signing back in (same guest) cancels the request; the account stays.
    const again = await request(h.server)
      .post('/auth/login/guest')
      .send({ auth_id: guest.authId, primaryPlatform: 0 });
    expect(again.status).toBe(200);
    reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.CANCELLED);
    expect(reqDoc?.cancelledAt).toBeTruthy();

    // Even once the old due time passes, a cancelled request is never purged.
    await h.connection
      .collection('account-deletion-requests')
      .updateOne({ _id: reqDoc!._id }, { $set: { deleteAt: new Date(0) } });
    await userTask.processPendingAccDeletions();
    const user = await findUser(guest.mongoId);
    expect(user?.accStatus).toBe(UserAccStatus.ACTIVE);
    await h.connection
      .collection('account-deletion-requests')
      .deleteOne({ _id: reqDoc!._id });
  }, 120000);

  it('BF32 · client flow: the old session can neither refresh nor cancel; without a sign-in it stays pending; a tapped sign-in cancels', async () => {
    const guest = await guestWithMongoId('bf32-client');
    const delRes = await request(h.server)
      .delete('/user/delete/me')
      .set(h.authHeader(guest.accessToken));
    expect(delRes.status).toBe(200);

    // What a client's automatic paths would send (launch / resume / the
    // 10-minute timer refresh with the saved refresh token; any API call with
    // the saved access token): both refused, and neither cancels the request.
    const refresh = await request(h.server)
      .post('/auth/refresh')
      .set('Authorization', `Bearer ${guest.refreshToken}`);
    expect(refresh.status).toBe(401);
    expect(refresh.body?.access_token).toBeUndefined();
    const find = await request(h.server)
      .get('/user/find')
      .set(h.authHeader(guest.accessToken));
    expect(find.status).toBe(401);

    // No sign-in → still pending (the cron leaves it inside the grace).
    let reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.PENDING);
    await userTask.processPendingAccDeletions();
    reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.PENDING);
    expect(reqDoc?.cancelledAt).toBeFalsy();

    // The Captain taps Play as Guest (the client kept the guest pair): the
    // sign-in cancels the deletion and the account stays.
    const again = await request(h.server)
      .post('/auth/login/guest')
      .send({ auth_id: guest.authId, primaryPlatform: 0 });
    expect(again.status).toBe(200);
    reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.CANCELLED);
    const user = await findUser(guest.mongoId);
    expect(user?.accStatus).toBe(UserAccStatus.ACTIVE);
    await h.connection
      .collection('account-deletion-requests')
      .deleteOne({ _id: reqDoc!._id });
  }, 120000);
});
