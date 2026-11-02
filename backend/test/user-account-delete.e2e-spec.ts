/**
 * Account deletion purge flow:
 * 1) Successful end-to-end wipe (incl. play sessions and daily cap counters)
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
import { LeaderboardService } from '../src/modules/leaderboard/leaderboard.service';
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
  let leaderboard: LeaderboardService;

  beforeAll(async () => {
    h = await createE2eHarness();
    userTask = h.app.get(UserTaskService);
    leaderboard = h.app.get(LeaderboardService);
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

  it('success: DELETE /user/delete/me then cron completes full purge', async () => {
    const guest = await guestWithMongoId('del-ok');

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
  }, 120000);

  it('mid-break: artificial step failure keeps DELETING; retry finishes remaining', async () => {
    const guest = await guestWithMongoId('del-fail');

    const delRes = await request(h.server)
      .delete('/user/delete/me')
      .set(h.authHeader(guest.accessToken));
    expect(delRes.status).toBe(200);

    await makeDeleteDue(guest.mongoId);

    const spy = jest
      .spyOn(leaderboard, 'deleteByUserId')
      .mockRejectedValueOnce(new Error('ARTIFICIAL_PURGE_FAIL_leaderboard'));

    await userTask.processPendingAccDeletions();

    // Freeze due time so the scheduled Interval cannot finish the wipe before asserts.
    await h.connection.collection('account-deletion-requests').updateOne(
      { userId: new Types.ObjectId(guest.mongoId) },
      { $set: { deleteAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } },
    );

    let reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.DELETING);
    expect(reqDoc?.lastError).toMatch(/leaderboard|ARTIFICIAL_PURGE_FAIL/i);
    expect(Array.isArray(reqDoc?.completedSteps)).toBe(true);
    expect((reqDoc?.completedSteps as string[]).length).toBeGreaterThan(0);
    expect(reqDoc?.completedSteps).not.toContain('user');
    expect(reqDoc?.completedSteps).not.toContain('leaderboard');

    // Soft-block already applied; user row still present
    let user = await findUser(guest.mongoId);
    expect(user).toBeTruthy();
    expect(user?.accStatus).toBe(UserAccStatus.BLOCKED);

    const stepsAfterFail = [...(reqDoc?.completedSteps as string[])];

    spy.mockRestore();
    await makeDeleteDue(guest.mongoId);
    await userTask.processPendingAccDeletions();

    reqDoc = await findDeleteReq(guest.mongoId);
    expect(reqDoc?.status).toBe(DeleteAccReqStatus.COMPLETED);
    expect(reqDoc?.completedSteps).toEqual(
      expect.arrayContaining(stepsAfterFail),
    );
    expect(reqDoc?.completedSteps).toContain('leaderboard');
    expect(reqDoc?.completedSteps).toContain('user');
    expect(reqDoc?.completedSteps?.length).toBe(USER_PURGE_STEPS.length);

    user = await findUser(guest.mongoId);
    expect(user).toBeNull();
  }, 120000);
});
