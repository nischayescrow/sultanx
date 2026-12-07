/**
 * Industry-style concurrency / double-grant tests for claim reserve.
 *
 * Verifies reserve-before-grant under simultaneous claims for:
 * - Daily reward: GET/POST /reward/claim (T27, M04: once per day; one
 *   parallel claim wins, the rest and any repeat get 400
 *   DAILY_REWARD_LOCKED; one claim row and one RC ledger row)
 * - Mission reward: POST /missions/claim
 *
 * Scenarios (per claim type):
 * - classic 2-way race
 * - burst (10 parallel HTTP)
 * - high contention via in-process service calls (bypass HTTP throttle)
 * - repeat claim after winner (idempotent reject)
 * - DB invariants: single reserved state + single reward grant audit
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=claim-concurrency
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { UserDailyRewardService } from '../src/modules/daily-reward/userDailyRewardService.service';
import { ClockService } from '../src/modules/clock/clock.service';
import { MissionProgressTransactionService } from '../src/modules/mission-progress-transactions/mission-progress-transaction.service';
import {
  MissionProgressStatus,
  MissionType,
} from '../src/modules/mission/types/mission.type';
import { RewardGrantKind } from '../src/modules/reward-grant/schemas/reward-grant.schema';

type ClaimOutcome = {
  status: number;
  ok: boolean;
  body: Record<string, unknown>;
};

type SettledClaims = {
  outcomes: ClaimOutcome[];
  successes: ClaimOutcome[];
  rejects: ClaimOutcome[];
  throttled: ClaimOutcome[];
  other: ClaimOutcome[];
};

/** Guest login `data.id` is playerId; JWT `user_id` is the Mongo user ObjectId. */
function mongoUserIdFromSession(session: GuestSession): string {
  const token = session.accessToken;
  const parts = token.split('.');
  if (parts.length < 2) {
    throw new Error('access token missing payload');
  }
  const json = Buffer.from(parts[1], 'base64url').toString('utf8');
  const payload = JSON.parse(json) as { user_id?: string };
  if (!payload.user_id || !Types.ObjectId.isValid(payload.user_id)) {
    throw new Error(`JWT missing valid user_id: ${json}`);
  }
  return String(payload.user_id);
}

async function flushDailyCaches(h: E2eHarness, userId: string): Promise<void> {
  await Promise.all([
    h.redis.del('dailyRewardData:currentCycle'),
    h.redis.delPattern('dailyRewardData:*'),
    h.redis.delPattern(`getDailyReward:user:${userId}`),
    h.redis.delPattern('dailyRewardProgressData:*'),
  ]);
}

async function flushMissionCaches(
  h: E2eHarness,
  userId: string,
  seasonId: number,
): Promise<void> {
  await Promise.all([
    h.redis.delPattern(`missionProgress:*`),
    h.redis.del(`missionProgress:user:${userId}:season:${seasonId}`),
  ]);
}

function summarize(outcomes: ClaimOutcome[]): SettledClaims {
  const successes = outcomes.filter((o) => o.ok && o.status === 200);
  const rejects = outcomes.filter(
    (o) => !o.ok && (o.status === 400 || o.status === 409),
  );
  const throttled = outcomes.filter((o) => o.status === 429);
  const other = outcomes.filter(
    (o) =>
      !successes.includes(o) && !rejects.includes(o) && !throttled.includes(o),
  );
  return { outcomes, successes, rejects, throttled, other };
}

async function parallelHttp(
  count: number,
  runOne: () => Promise<{ status: number; body: Record<string, unknown> }>,
): Promise<SettledClaims> {
  const results = await Promise.all(
    Array.from({ length: count }, async () => {
      try {
        const res = await runOne();
        return {
          status: res.status,
          ok: res.status >= 200 && res.status < 300,
          body: res.body,
        };
      } catch (error) {
        return {
          status: 0,
          ok: false,
          body: { error: String((error as Error)?.message ?? error) },
        };
      }
    }),
  );
  return summarize(results);
}

async function parallelService(
  count: number,
  runOne: () => Promise<unknown>,
): Promise<{ successes: number; failures: number; errors: string[] }> {
  const settled = await Promise.allSettled(
    Array.from({ length: count }, () => runOne()),
  );
  const successes = settled.filter((s) => s.status === 'fulfilled').length;
  const failures = settled.filter((s) => s.status === 'rejected');
  return {
    successes,
    failures: failures.length,
    errors: failures.map((f) =>
      f.status === 'rejected' ? String(f.reason?.message ?? f.reason) : '',
    ),
  };
}

function expectSingleWinner(label: string, settled: SettledClaims): void {
  // Throttle noise is allowed only if it did not create extra successes.
  expect(settled.other).toEqual([]);
  expect(settled.successes.length).toBe(1);
  expect(settled.rejects.length + settled.throttled.length).toBe(
    settled.outcomes.length - 1,
  );
  // Prefer real claim rejects over throttle for meaningful concurrency proof.
  if (settled.throttled.length > 0) {
    // eslint-disable-next-line no-console
    console.warn(
      `[${label}] ${settled.throttled.length}/${settled.outcomes.length} hit HTTP 429 — service-level tests cover DB race without throttle`,
    );
  }
}

describe('Claim concurrency / reserve-before-grant (e2e)', () => {
  let h: E2eHarness;
  let dailySession: GuestSession;
  let missionSession: GuestSession;
  let seedReady = false;
  let missionReady = false;
  let missionId = 0;
  let seasonId = 0;
  let rewardId: Types.ObjectId | null = null;

  beforeAll(async () => {
    h = await createE2eHarness();
    dailySession = await h.auth('claim-conc-daily');
    missionSession = await h.auth('claim-conc-mission');

    const activeCycle = await h.connection
      .collection('daily-reward')
      .findOne({ isActive: true });
    seedReady =
      !!activeCycle &&
      Array.isArray(activeCycle.rewards) &&
      activeCycle.rewards.length >= 1;

    // The season that has started (BF21: a future Ramadan row can be active).
    const season = await h.connection
      .collection('seasons')
      .findOne(
        { isActive: true, startDate: { $lte: new Date() } },
        { sort: { startDate: -1 } },
      );
    if (!season) return;

    seasonId = Number(season.seasonId);
    const catalogMission = await h.connection.collection('missions').findOne({
      seasonId,
      isActive: { $ne: false },
      rewardId: { $exists: true, $ne: null },
    });
    if (!catalogMission) return;

    missionId = Number(catalogMission.missionId);
    rewardId = catalogMission.rewardId as Types.ObjectId;

    const rewardDoc = await h.connection
      .collection('gameData')
      .findOne({ _id: rewardId });
    if (!rewardDoc) return;

    missionReady = true;
  }, 180000);

  afterAll(async () => {
    // Extra cleanup for mission collections not covered by default user wipe list.
    const mongoIds = [dailySession, missionSession]
      .filter(Boolean)
      .map((s) => mongoUserIdFromSession(s));
    for (const userId of mongoIds) {
      const oid = new Types.ObjectId(userId);
      await h.connection
        .collection('mission-progress')
        .deleteMany({ userId: oid })
        .catch(() => undefined);
      await h.connection
        .collection('mission-progress-transactions')
        .deleteMany({ userId: oid })
        .catch(() => undefined);
      h.cleanup.trackUser(userId);
    }
    await closeHarness(h);
  }, 180000);

  async function resetDailyClaimable(session: GuestSession): Promise<{
    day: number;
    mongoUserId: string;
  }> {
    const mongoUserId = mongoUserIdFromSession(session);
    h.cleanup.trackUser(mongoUserId);

    // Ensure progress exists via API, then clear today's claim bit.
    const progressRes = await request(h.server)
      .get('/reward/reward-progress')
      .set(h.authHeader(session.accessToken));
    expect(progressRes.status).toBe(200);

    const currentDay = Number(progressRes.body.data.currentDay);
    const userOid = new Types.ObjectId(mongoUserId);

    await h.connection.collection('daily-reward-progress').updateOne(
      { userId: userOid },
      {
        $set: {
          claimStateMask: 0,
          bumperRewardClaimed: false,
          currentDay,
          lastClaimedAt: null,
        },
      },
    );
    await flushDailyCaches(h, mongoUserId);
    return { day: currentDay, mongoUserId };
  }

  async function prepareMissionClaimable(
    session: GuestSession,
  ): Promise<string> {
    const mongoUserId = mongoUserIdFromSession(session);
    h.cleanup.trackUser(mongoUserId);
    const userOid = new Types.ObjectId(mongoUserId);

    // Wipe prior ledger/progress for this mission so claim is eligible.
    await h.connection.collection('mission-progress-transactions').deleteMany({
      userId: userOid,
      seasonId,
      missionId,
    });

    const progressCol = h.connection.collection('mission-progress');
    const existing = await progressCol.findOne({
      userId: userOid,
      seasonId,
    });

    const item = {
      missionId,
      type: MissionType.DAILY,
      count: 1,
      stateCount: 0,
      status: MissionProgressStatus.COMPLETED,
      claimedAt: null,
      gameDataTrnxId: null,
    };

    let progressId: Types.ObjectId;
    if (existing?._id) {
      progressId = existing._id as Types.ObjectId;
      const hasItem = Array.isArray(existing.progress)
        ? existing.progress.some(
            (p: { missionId: number }) => p.missionId === missionId,
          )
        : false;

      if (hasItem) {
        await progressCol.updateOne(
          { _id: progressId, 'progress.missionId': missionId },
          {
            $set: {
              'progress.$.status': MissionProgressStatus.COMPLETED,
              'progress.$.claimedAt': null,
              'progress.$.gameDataTrnxId': null,
              'progress.$.count': 1,
            },
          },
        );
      } else {
        await progressCol.updateOne(
          { _id: progressId },
          { $push: { progress: item } },
        );
      }
    } else {
      const inserted = await progressCol.insertOne({
        userId: userOid,
        seasonId,
        progress: [item],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      progressId = inserted.insertedId;
      h.cleanup.trackDoc('mission-progress', String(progressId));
    }

    const ledger = await h.connection
      .collection('mission-progress-transactions')
      .insertOne({
        userId: userOid,
        seasonId,
        missionId,
        missionProgressId: progressId,
        rewardId,
        status: MissionProgressStatus.COMPLETED,
        completedAt: new Date(),
        claimedAt: null,
        gameDataTrnxId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    h.cleanup.trackDoc(
      'mission-progress-transactions',
      String(ledger.insertedId),
    );

    await flushMissionCaches(h, mongoUserId, seasonId);
    return mongoUserId;
  }

  /**
   * BF16 (Maulik §83 #2): a mission claim pays the mission RC table through
   * the reward-grant pipeline (one `reward_grants` row of kind mission per
   * Captain, season and mission), no longer a game-data transaction.
   */
  async function countMissionClaimTrxns(userId: string): Promise<number> {
    return h.connection.collection('reward_grants').countDocuments({
      userId: new Types.ObjectId(userId),
      kind: RewardGrantKind.MISSION,
    });
  }

  /** RC ledger rows the mission claims wrote (one per paid grant). */
  async function countMissionRcLedger(userId: string): Promise<number> {
    return h.connection.collection('wallet_transactions').countDocuments({
      userId: new Types.ObjectId(userId),
      source: 'mission',
    });
  }

  describe('Daily reward claim concurrency (T27, M04: one claim per day)', () => {
    // Pin the server clock to a Monday (50 RC day) for these cases only.
    const MONDAY = new Date('2026-10-19T09:00:00.000Z');
    let clockSpy: jest.SpyInstance | undefined;
    const ledgerUsers: string[] = [];

    afterAll(async () => {
      // Ledger rows are not in the generic e2e cleanup list.
      await h.connection
        .collection('wallet_transactions')
        .deleteMany({
          userId: { $in: ledgerUsers.map((id) => new Types.ObjectId(id)) },
          source: 'daily_bonus',
        })
        .catch(() => undefined);
    });

    beforeEach(() => {
      clockSpy = jest
        .spyOn(h.app.get(ClockService), 'now')
        .mockReturnValue(MONDAY);
    });

    afterEach(() => {
      clockSpy?.mockRestore();
    });

    async function countClaimRows(userId: string): Promise<number> {
      ledgerUsers.push(userId);
      return h.connection.collection('daily_reward_claims').countDocuments({
        userId: new Types.ObjectId(userId),
      });
    }

    async function countDailyBonusLedger(userId: string): Promise<number> {
      return h.connection.collection('wallet_transactions').countDocuments({
        userId: new Types.ObjectId(userId),
        source: 'daily_bonus',
      });
    }

    function expectOneClaim(label: string, settled: SettledClaims): string {
      expectSingleWinner(label, settled);
      for (const r of settled.rejects) {
        expect(r.body.code).toBe('DAILY_REWARD_LOCKED');
      }
      const ids = new Set(
        settled.successes.map(
          (o) => (o.body.data as { claim_id?: string } | undefined)?.claim_id,
        ),
      );
      expect(ids.size).toBe(1);
      return [...ids][0] as string;
    }

    it('2 parallel HTTP claims → one claim row and one RC ledger row', async () => {
      if (!seedReady) return;
      const { day, mongoUserId } = await resetDailyClaimable(dailySession);

      const settled = await parallelHttp(2, async () => {
        const res = await request(h.server)
          .get('/reward/claim')
          .query({ isBumper: false })
          .set(h.authHeader(dailySession.accessToken));
        return { status: res.status, body: res.body };
      });

      expectOneClaim('daily-http-2', settled);
      expect(await countClaimRows(mongoUserId)).toBe(1);
      expect(await countDailyBonusLedger(mongoUserId)).toBe(1);

      // The shipped client's bit-mask still shows the day as claimed.
      const progress = await h.connection
        .collection('daily-reward-progress')
        .findOne({ userId: new Types.ObjectId(mongoUserId) });
      const bit = 1 << (day - 1);
      expect((progress!.claimStateMask as number) & bit).toBe(bit);
    });

    it('10 parallel HTTP claims → one row; a repeat is 400 DAILY_REWARD_LOCKED', async () => {
      if (!seedReady) return;
      const burstSession = await h.auth('claim-conc-daily-burst');
      const { mongoUserId } = await resetDailyClaimable(burstSession);

      const settled = await parallelHttp(10, async () => {
        const res = await request(h.server)
          .post('/reward/claim')
          .send({})
          .set(h.authHeader(burstSession.accessToken));
        return { status: res.status, body: res.body };
      });

      expectOneClaim('daily-http-10', settled);
      expect(await countClaimRows(mongoUserId)).toBe(1);
      expect(await countDailyBonusLedger(mongoUserId)).toBe(1);

      const again = await request(h.server)
        .post('/reward/claim')
        .send({})
        .set(h.authHeader(burstSession.accessToken));
      expect(again.status).toBe(400);
      expect(again.body.code).toBe('DAILY_REWARD_LOCKED');
      expect(await countDailyBonusLedger(mongoUserId)).toBe(1);
    });

    it('50 parallel in-process claims → one claim row and one ledger row', async () => {
      if (!seedReady) return;
      const svcSession = await h.auth('claim-conc-daily-svc');
      const { mongoUserId } = await resetDailyClaimable(svcSession);

      const dailySvc = h.app.get(UserDailyRewardService);
      const settled = await Promise.allSettled(
        Array.from({ length: 50 }, () =>
          dailySvc.claimReward(mongoUserId, false),
        ),
      );

      const ok = settled.filter(
        (
          s,
        ): s is PromiseFulfilledResult<
          Awaited<ReturnType<typeof dailySvc.claimReward>>
        > => s.status === 'fulfilled',
      );
      expect(ok).toHaveLength(1);
      expect(
        settled.filter(
          (s) =>
            s.status === 'rejected' &&
            (s.reason as { response?: { code?: string } })?.response?.code ===
              'DAILY_REWARD_LOCKED',
        ),
      ).toHaveLength(49);
      expect(await countClaimRows(mongoUserId)).toBe(1);
      expect(await countDailyBonusLedger(mongoUserId)).toBe(1);
    });
  });

  describe('Mission reward claim concurrency', () => {
    it('2 parallel HTTP claims → exactly one success', async () => {
      if (!missionReady) return;
      const mongoUserId = await prepareMissionClaimable(missionSession);
      const before = await countMissionClaimTrxns(mongoUserId);

      const settled = await parallelHttp(2, async () => {
        const res = await request(h.server)
          .post('/missions/claim')
          .set(h.authHeader(missionSession.accessToken))
          .send({ missionId });
        return { status: res.status, body: res.body };
      });

      expectSingleWinner('mission-http-2', settled);

      const ledger = await h.connection
        .collection('mission-progress-transactions')
        .findOne({
          userId: new Types.ObjectId(mongoUserId),
          seasonId,
          missionId,
        });
      expect(ledger?.status).toBe(MissionProgressStatus.CLAIMED);
      expect(ledger?.gameDataTrnxId).toBeTruthy();

      const progress = await h.connection.collection('mission-progress').findOne({
        userId: new Types.ObjectId(mongoUserId),
        seasonId,
      });
      const item = (
        progress?.progress as Array<{ missionId: number; status: string }>
      )?.find((p) => p.missionId === missionId);
      expect(item?.status).toBe(MissionProgressStatus.CLAIMED);

      const after = await countMissionClaimTrxns(mongoUserId);
      expect(after - before).toBe(1);
    });

    it('10 parallel HTTP claims → exactly one success + one grant row', async () => {
      if (!missionReady) return;
      const burstSession = await h.auth('claim-conc-mission-burst');
      const mongoUserId = await prepareMissionClaimable(burstSession);
      const before = await countMissionClaimTrxns(mongoUserId);

      const settled = await parallelHttp(10, async () => {
        const res = await request(h.server)
          .post('/missions/claim')
          .set(h.authHeader(burstSession.accessToken))
          .send({ missionId });
        return { status: res.status, body: res.body };
      });

      expectSingleWinner('mission-http-10', settled);
      expect(settled.rejects.length).toBeGreaterThanOrEqual(1);

      const after = await countMissionClaimTrxns(mongoUserId);
      expect(after - before).toBe(1);

      const again = await request(h.server)
        .post('/missions/claim')
        .set(h.authHeader(burstSession.accessToken))
        .send({ missionId });
      expect(again.status).toBe(400);
    });

    it('50 parallel in-process claims → exactly one grant (DB race)', async () => {
      if (!missionReady) return;
      const svcSession = await h.auth('claim-conc-mission-svc');
      const mongoUserId = await prepareMissionClaimable(svcSession);
      const before = await countMissionClaimTrxns(mongoUserId);

      const ledgerBefore = await countMissionRcLedger(mongoUserId);
      const trxnSvc = h.app.get(MissionProgressTransactionService);
      const result = await parallelService(50, () =>
        trxnSvc.claimReward({
          userId: mongoUserId,
          seasonId,
          missionId,
        }),
      );

      expect(result.successes).toBe(1);
      expect(result.failures).toBe(49);
      expect(
        result.errors.every((e) => /already claimed/i.test(e)),
      ).toBe(true);

      const after = await countMissionClaimTrxns(mongoUserId);
      expect(after - before).toBe(1);
      // one RC ledger row: the RC was paid once
      expect((await countMissionRcLedger(mongoUserId)) - ledgerBefore).toBe(1);

      const ledger = await h.connection
        .collection('mission-progress-transactions')
        .findOne({
          userId: new Types.ObjectId(mongoUserId),
          seasonId,
          missionId,
        });
      expect(ledger?.status).toBe(MissionProgressStatus.CLAIMED);
    });

    it('mixed waves: 5 then 5 more after first wave settles → still one total grant', async () => {
      if (!missionReady) return;
      const waveSession = await h.auth('claim-conc-mission-waves');
      const mongoUserId = await prepareMissionClaimable(waveSession);
      const before = await countMissionClaimTrxns(mongoUserId);

      const wave1 = await parallelHttp(5, async () => {
        const res = await request(h.server)
          .post('/missions/claim')
          .set(h.authHeader(waveSession.accessToken))
          .send({ missionId });
        return { status: res.status, body: res.body };
      });
      expectSingleWinner('mission-wave-1', wave1);

      const wave2 = await parallelHttp(5, async () => {
        const res = await request(h.server)
          .post('/missions/claim')
          .set(h.authHeader(waveSession.accessToken))
          .send({ missionId });
        return { status: res.status, body: res.body };
      });
      expect(wave2.successes.length).toBe(0);
      expect(wave2.rejects.length + wave2.throttled.length).toBe(5);

      const after = await countMissionClaimTrxns(mongoUserId);
      expect(after - before).toBe(1);
    });
  });
});
