/**
 * Daily reward module — API smoke + simulated 7-day week with week-start reset.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=daily-reward-week
 */
import request from 'supertest';
import { Types } from 'mongoose';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import {
  DAILY_REWARD_TZ,
  getRiyadhCalendarDayUtc,
} from '../src/modules/daily-reward/utils/daily-reward-date.util';

dayjs.extend(utc);
dayjs.extend(timezone);

function riyadhDayOffset(offsetDays: number): Date {
  return dayjs()
    .tz(DAILY_REWARD_TZ)
    .startOf('day')
    .add(offsetDays, 'day')
    .utc()
    .toDate();
}

type CycleSnapshot = {
  _id: Types.ObjectId;
  startDate: Date;
  endDate: Date;
  rewards: Array<Record<string, unknown>>;
};

async function flushDailyRewardCaches(h: E2eHarness): Promise<void> {
  await h.redis.del('dailyRewardData:currentCycle');
  await h.redis.delPattern('dailyRewardData:*');
  await h.redis.delPattern('getDailyReward:user:*');
  await h.redis.delPattern('dailyRewardProgressData:*');
}

/** Shift the active 7-day window so Riyadh "today" is day index `todayOffsetInCycle` (0–6). */
async function setSimulatedCycleDay(
  h: E2eHarness,
  cycle: CycleSnapshot,
  todayOffsetInCycle: number,
): Promise<void> {
  const weekDates = Array.from({ length: 7 }, (_, i) =>
    riyadhDayOffset(i - todayOffsetInCycle),
  );

  const rewards = [...cycle.rewards];
  for (let i = 0; i < Math.min(7, rewards.length); i++) {
    rewards[i] = { ...cycle.rewards[i], date: weekDates[i] };
  }

  await h.connection.collection('daily-reward').updateOne(
    { _id: cycle._id },
    {
      $set: {
        startDate: weekDates[0],
        endDate: weekDates[6],
        rewards,
      },
    },
  );

  await flushDailyRewardCaches(h);
}

describe('Daily reward module (e2e)', () => {
  let h: E2eHarness;
  let session: GuestSession;
  let admin: GuestSession;
  let cycleSnapshot: CycleSnapshot | null = null;
  let seedReady = false;

  beforeAll(async () => {
    h = await createE2eHarness();
    session = await h.auth('daily-reward-week');
    // /reward/progress/reset is @AdminOnly; promote a separate disposable user (UserRole.ADMIN = 1).
    // The player session must stay a normal user: admin accounts are hidden from player lookups.
    admin = await h.auth('daily-reward-admin');
    const adminLink = await h.connection
      .collection('userAuthProviders')
      .findOne({ authType: 3, authId: admin.authId });
    await h.connection
      .collection('users')
      .updateOne({ _id: adminLink?.userId }, { $set: { role: 1 } });
    // session.userId is the public playerId; track the Mongo id so cleanup deletes this admin.
    if (adminLink?.userId) h.cleanup.trackUser(String(adminLink.userId));

    const active = await h.connection
      .collection('daily-reward')
      .findOne({ isActive: true });

    if (active?._id) {
      cycleSnapshot = {
        _id: active._id as Types.ObjectId,
        startDate: active.startDate as Date,
        endDate: active.endDate as Date,
        rewards: (active.rewards as Array<Record<string, unknown>>).map(
          (r) => ({ ...r }),
        ),
      };
      seedReady = Array.isArray(active.rewards) && active.rewards.length >= 7;
    }
  }, 120000);

  afterAll(async () => {
    if (cycleSnapshot) {
      await h.connection.collection('daily-reward').updateOne(
        { _id: cycleSnapshot._id },
        {
          $set: {
            startDate: cycleSnapshot.startDate,
            endDate: cycleSnapshot.endDate,
            rewards: cycleSnapshot.rewards,
          },
        },
      );
      await flushDailyRewardCaches(h);
    }
    await closeHarness(h);
  }, 120000);

  describe('Reward HTTP APIs', () => {
    it('has active daily reward cycle in DB', () => {
      expect(seedReady).toBe(true);
    });

    it('GET /reward/daily-reward returns 7 days with current day flagged', async () => {
      if (!seedReady) return;

      const res = await request(h.server)
        .get('/reward/daily-reward')
        .set(h.authHeader(session.accessToken));

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body?.data)).toBe(true);
      expect(res.body.data).toHaveLength(7);

      const current = res.body.data.filter(
        (d: { isCurrentDay: boolean }) => d.isCurrentDay,
      );
      expect(current.length).toBe(1);
      expect(res.body.data.some((d: { day: number }) => d.day >= 1)).toBe(true);
    });

    it('GET /reward/reward-progress returns user progress', async () => {
      if (!seedReady) return;

      const res = await request(h.server)
        .get('/reward/reward-progress')
        .set(h.authHeader(session.accessToken));

      expect(res.status).toBe(200);
      expect(res.body?.data?.currentDay).toBeGreaterThanOrEqual(1);
      expect(res.body.data.currentDay).toBeLessThanOrEqual(7);
    });

    it('GET /reward/claim claims today or reports already claimed', async () => {
      if (!seedReady) return;

      const res = await request(h.server)
        .get('/reward/claim')
        .query({ isBumper: false })
        .set(h.authHeader(session.accessToken));

      expect([200, 400]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body?.message).toMatch(/claimed/i);
      }
    });
  });

  describe('Simulated week + reset (GET /reward/progress/reset)', () => {
    async function callReset() {
      return request(h.server)
        .get('/reward/progress/reset')
        .set(h.authHeader(admin.accessToken));
    }

    async function getProgress() {
      return request(h.server)
        .get('/reward/reward-progress')
        .set(h.authHeader(session.accessToken));
    }

    it('advances currentDay Mon–Sat and preserves claim mask', async () => {
      if (!seedReady || !cycleSnapshot) return;

      // Day 1 — week start reset
      await setSimulatedCycleDay(h, cycleSnapshot, 0);

      let reset = await callReset();
      expect(reset.status).toBe(200);
      expect(reset.body?.ok).toBe(true);

      let progress = await getProgress();
      expect(progress.status).toBe(200);
      expect(progress.body.data.currentDay).toBe(1);
      expect(progress.body.data.claimStateMask).toBe(0);
      expect(progress.body.data.bumperRewardClaimed).toBe(false);

      const progressUserId = progress.body.data.userId;

      // Simulate claimed days 1–2 before mid-week resets
      await h.connection.collection('daily-reward-progress').updateOne(
        { userId: new Types.ObjectId(String(progressUserId)) },
        {
          $set: {
            claimStateMask: 0b11,
            bumperRewardClaimed: false,
            currentDay: 2,
          },
        },
      );
      await flushDailyRewardCaches(h);

      for (const dayIndex of [1, 2, 3, 4, 5, 6]) {
        await setSimulatedCycleDay(h, cycleSnapshot, dayIndex);

        reset = await callReset();
        expect(reset.status).toBe(200);

        progress = await getProgress();

        expect(progress.status).toBe(200);
        expect(progress.body.data.currentDay).toBe(dayIndex + 1);
        expect(progress.body.data.claimStateMask).toBe(0b11);
        expect(progress.body.data.bumperRewardClaimed).toBe(false);
      }
    });

    it('resets mask and bumper on new week (simulated day 1 after day 7)', async () => {
      if (!seedReady || !cycleSnapshot) return;

      // End of week state
      await setSimulatedCycleDay(h, cycleSnapshot, 6);

      const baseProgress = await getProgress();
      const progressUserId = String(baseProgress.body.data.userId);

      await h.connection.collection('daily-reward-progress').updateOne(
        { userId: new Types.ObjectId(progressUserId) },
        {
          $set: {
            claimStateMask: 0b1111111,
            bumperRewardClaimed: true,
            currentDay: 7,
          },
        },
      );
      await flushDailyRewardCaches(h);

      let reset = await callReset();
      expect(reset.status).toBe(200);

      let progress = await getProgress();
      expect(progress.body.data.currentDay).toBe(7);
      expect(progress.body.data.claimStateMask).toBe(0b1111111);

      // New calendar week: redefine cycle so Riyadh today is day 1 again
      await setSimulatedCycleDay(h, cycleSnapshot, 0);

      reset = await callReset();
      expect(reset.status).toBe(200);

      progress = await getProgress();

      expect(progress.body.data.currentDay).toBe(1);
      expect(progress.body.data.claimStateMask).toBe(0);
      expect(progress.body.data.bumperRewardClaimed).toBe(false);

      const daily = await request(h.server)
        .get('/reward/daily-reward')
        .set(h.authHeader(session.accessToken));
      expect(daily.status).toBe(200);
      const currentDayRow = daily.body.data.find(
        (d: { isCurrentDay: boolean }) => d.isCurrentDay,
      );
      expect(currentDayRow?.day).toBe(1);
    });
  });
});
