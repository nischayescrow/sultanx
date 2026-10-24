import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { DailyRewardService } from './daily-reward.service';
import { RewardProgressService } from './reward-progress.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import {
  DAILY_REWARD_TZ,
  getRiyadhCalendarDayUtc,
  resolveCurrentDayInCycle,
} from './utils/daily-reward-date.util';

dayjs.extend(utc);
dayjs.extend(timezone);

/** UTC instant for Asia/Riyadh calendar midnight on YYYY-MM-DD. */
function riyadhMidnightUtc(ymd: string): Date {
  return dayjs.tz(`${ymd}T00:00:00`, DAILY_REWARD_TZ).utc().toDate();
}

function utcDay(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function buildWeekRewards(startYmd: string, weekIndex: number) {
  const start = utcDay(startYmd);
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
    const day: any = {
      date,
      rewardIds: [`w${weekIndex}-d${i + 1}`],
      rewardTitleText: {
        en: `W${weekIndex}D${i + 1}`,
        ar: `W${weekIndex}D${i + 1}`,
      },
      rewardAmtText: { en: `${(i + 1) * 100}`, ar: `${(i + 1) * 100}` },
    };
    if (i === 6) {
      day.bumperReward = {
        bmpTitleText: { en: 'Bumper Reward', ar: 'Bumper' },
        bmpAmtText: { en: '1000 Coins + 300xp', ar: '1000' },
        bumperRewardIds: [`w${weekIndex}-bumper`],
      };
    }
    return day;
  });
}

/** Two consecutive 7-day weeks in one document (14-day cycle). */
function buildTwoWeekCycle(startYmd: string) {
  const week1 = buildWeekRewards(startYmd, 1);
  const week2Start = dayjs.utc(startYmd).add(7, 'day').format('YYYY-MM-DD');
  const week2 = buildWeekRewards(week2Start, 2);
  const rewards = [...week1, ...week2];
  return {
    _id: 'cycle-14',
    isActive: true,
    startDate: rewards[0].date,
    endDate: rewards[13].date,
    displayName: 'SimTwoWeek',
    rewards,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

describe('Daily reward full cycle simulation (7-day weeks + rollover)', () => {
  let dailyRewardService: DailyRewardService;
  let rewardProgressService: RewardProgressService;

  /** Mutable in-memory Mongo stand-ins */
  let cycleStore: any[];
  let progressStore: any[];
  let redisStore: Map<string, string>;

  const dailyRewardRepo = {
    getActiveOne: jest.fn(async () => {
      const doc = cycleStore.find((c) => c.isActive);
      if (!doc) throw new Error('no active');
      return structuredClone(doc);
    }),
    findById: jest.fn(async (id: string) => {
      const doc = cycleStore.find((c) => String(c._id) === String(id));
      if (!doc) throw new Error('not found');
      return structuredClone(doc);
    }),
    findAll: jest.fn(async () => structuredClone(cycleStore)),
    update: jest.fn(async (id: string, data: any) => {
      const idx = cycleStore.findIndex((c) => String(c._id) === String(id));
      cycleStore[idx] = { ...cycleStore[idx], ...data, updatedAt: new Date() };
      return structuredClone(cycleStore[idx]);
    }),
    deactiveOthers: jest.fn(async (id: string) => {
      cycleStore.forEach((c) => {
        c.isActive = String(c._id) === String(id);
      });
    }),
  };

  const rewardProgressRepo = {
    findAll: jest.fn(async () =>
      progressStore.map((p) => ({
        ...p,
        id: String(p._id),
      })),
    ),
    findById: jest.fn(async (id: string) => {
      const doc = progressStore.find((p) => String(p._id) === String(id));
      if (!doc) throw new Error('progress not found');
      return structuredClone(doc);
    }),
    findByUserId: jest.fn(async (userId: string) => {
      const doc = progressStore.find(
        (p) => String(p.userId) === String(userId),
      );
      if (!doc) throw new Error('progress not found');
      return structuredClone(doc);
    }),
    update: jest.fn(async (id: string, data: any) => {
      const idx = progressStore.findIndex((p) => String(p._id) === String(id));
      progressStore[idx] = { ...progressStore[idx], ...data };
      return structuredClone(progressStore[idx]);
    }),
    create: jest.fn(),
    delete: jest.fn(),
    deleteByUserId: jest.fn(),
  };

  const redisService = {
    get: jest.fn(async (key: string) => redisStore.get(key) ?? null),
    set: jest.fn(async (key: string, val: any) => {
      redisStore.set(key, typeof val === 'string' ? val : JSON.stringify(val));
    }),
    del: jest.fn(async (key: string) => {
      redisStore.delete(key);
    }),
    delPattern: jest.fn(async (pattern: string) => {
      const prefix = pattern.replace('*', '');
      for (const key of [...redisStore.keys()]) {
        if (key.startsWith(prefix)) redisStore.delete(key);
      }
    }),
    delLangKeys: jest.fn(async (prefix: string) => {
      for (const key of [...redisStore.keys()]) {
        if (key.startsWith(prefix)) redisStore.delete(key);
      }
    }),
  };

  const localService = {
    translate: jest.fn((t: any) => t?.en ?? String(t)),
    translateByI18: jest.fn((key: string) => key),
  };

  async function claimDay(mask: number, day: number) {
    return mask | (1 << (day - 1));
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    redisStore = new Map();
    cycleStore = [buildTwoWeekCycle('2026-09-06')];
    progressStore = [
      {
        _id: 'prog1',
        userId: 'user1',
        claimStateMask: 0,
        bumperRewardClaimed: false,
        currentDay: 1,
        lastClaimedAt: null,
      },
    ];

    // Manual wiring avoids Nest circular-token issues between these two services
    dailyRewardService = new DailyRewardService(
      dailyRewardRepo as any,
      redisService as any,
      localService as any,
      {} as any,
    );
    rewardProgressService = new RewardProgressService(
      rewardProgressRepo as any,
      dailyRewardService,
      redisService as any,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function setNowToRiyadhDay(ymd: string) {
    jest.useFakeTimers({ advanceTimers: true });
    jest.setSystemTime(riyadhMidnightUtc(ymd));
  }

  it('walks week 1 day-by-day: currentDay advances, claims preserved mid-week', async () => {
    const week1Days = [
      '2026-09-06',
      '2026-09-07',
      '2026-09-08',
      '2026-09-09',
      '2026-09-10',
      '2026-09-11',
      '2026-09-12',
    ];

    for (let i = 0; i < week1Days.length; i++) {
      setNowToRiyadhDay(week1Days[i]);

      const active = await dailyRewardService.getActiveCycle(Language.ENGLISH);
      expect(active.data.rewards).toHaveLength(7);
      expect(resolveCurrentDayInCycle(active.data.rewards)).toBe(i + 1);

      // Simulate user claimed yesterday before reset (except day 1)
      if (i > 0) {
        progressStore[0].claimStateMask = await claimDay(
          progressStore[0].claimStateMask,
          i, // previous day index in week
        );
      }

      await rewardProgressService.resetAllUserDailyReward();

      expect(progressStore[0].currentDay).toBe(i + 1);
      // Mid-week: mask not wiped
      if (i + 1 !== 1) {
        expect(progressStore[0].claimStateMask).not.toBe(0);
      }
      expect(progressStore[0].bumperRewardClaimed).toBe(false);
    }

    // After day 7 reset, user can have claimed days 1-6 from prior loops + optionally day 7
    expect(progressStore[0].currentDay).toBe(7);
  });

  it('at end of week 1 → week 2: currentDay resets to 1 and claim mask cleared', async () => {
    // End of week 1: user claimed all 7 days + bumper
    setNowToRiyadhDay('2026-09-12');
    progressStore[0].currentDay = 7;
    progressStore[0].claimStateMask = 0b1111111;
    progressStore[0].bumperRewardClaimed = true;

    await rewardProgressService.resetAllUserDailyReward();
    expect(progressStore[0].currentDay).toBe(7);
    expect(progressStore[0].claimStateMask).toBe(0b1111111);

    // Midnight Riyadh of week 2 day 1
    setNowToRiyadhDay('2026-09-13');
    const active = await dailyRewardService.getActiveCycle(Language.ENGLISH);
    expect(active.data.rewards[0].reward_ids[0]).toBe('w2-d1');
    expect(resolveCurrentDayInCycle(active.data.rewards)).toBe(1);

    await rewardProgressService.resetAllUserDailyReward();

    expect(progressStore[0].currentDay).toBe(1);
    expect(progressStore[0].claimStateMask).toBe(0);
    expect(progressStore[0].bumperRewardClaimed).toBe(false);
  });

  it('walks week 2 fully then rolls dates on cycle expiry (reuse, no next cycle)', async () => {
    const week2Days = [
      '2026-09-13',
      '2026-09-14',
      '2026-09-15',
      '2026-09-16',
      '2026-09-17',
      '2026-09-18',
      '2026-09-19',
    ];

    for (let i = 0; i < week2Days.length; i++) {
      setNowToRiyadhDay(week2Days[i]);
      await rewardProgressService.resetAllUserDailyReward();
      expect(progressStore[0].currentDay).toBe(i + 1);
    }

    // Day after endDate (2026-09-19) → renew should roll 14 days: 20/09 → 03/10
    setNowToRiyadhDay('2026-09-20');
    const before = structuredClone(cycleStore[0]);
    expect(
      new Date(before.endDate).toISOString().startsWith('2026-09-19'),
    ).toBe(true);

    await rewardProgressService.resetAllUserDailyReward();

    const after = cycleStore[0];
    expect(
      new Date(after.startDate).toISOString().startsWith('2026-09-20'),
    ).toBe(true);
    expect(new Date(after.endDate).toISOString().startsWith('2026-10-03')).toBe(
      true,
    );
    expect(after.rewards).toHaveLength(14);
    // Reward ids/text preserved (only dates change)
    expect(after.rewards[0].rewardIds[0]).toBe('w1-d1');
    expect(after.rewards[7].rewardIds[0]).toBe('w2-d1');
    expect(after.rewards[13].bumperReward.bumperRewardIds[0]).toBe('w2-bumper');

    expect(progressStore[0].currentDay).toBe(1);
    expect(progressStore[0].claimStateMask).toBe(0);
    expect(progressStore[0].bumperRewardClaimed).toBe(false);
  });

  it('activates next cycle document when present instead of reusing', async () => {
    const next = buildTwoWeekCycle('2026-09-20');
    next._id = 'cycle-next';
    next.isActive = false;
    next.displayName = 'NextCycle';
    cycleStore.push(next);

    setNowToRiyadhDay('2026-09-20');
    await rewardProgressService.resetAllUserDailyReward();

    expect(cycleStore.find((c) => c._id === 'cycle-14').isActive).toBe(false);
    expect(cycleStore.find((c) => c._id === 'cycle-next').isActive).toBe(true);
    expect(progressStore[0].currentDay).toBe(1);
  });

  it('findById week window uses step 7 (not 6) for week 2', async () => {
    setNowToRiyadhDay('2026-09-15'); // week 2 day 3
    const byId = await dailyRewardService.findById('cycle-14');
    expect(byId.data.rewards).toHaveLength(7);
    expect(String(byId.data.rewards[0].rewardIds[0])).toBe('w2-d1');
    expect(resolveCurrentDayInCycle(byId.data.rewards)).toBe(3);
  });

  it('bumper amt text uses bmpAmtText (not title)', async () => {
    setNowToRiyadhDay('2026-09-12');
    const active = await dailyRewardService.getActiveCycle(Language.ENGLISH);
    const bumper = active.data.rewards[6].bumper_reward;
    expect(bumper?.bmp_amt_text).toBe('1000 Coins + 300xp');
    expect(bumper?.bmp_title_text).toBe('Bumper Reward');
  });

  it('handles missed renew days: rolls enough full cycles to cover today', async () => {
    // Skip ahead ~20 days past end (end was 19/09) → need two 14-day rolls
    setNowToRiyadhDay('2026-10-10');
    await dailyRewardService.getActiveCycle(Language.ENGLISH);

    const after = cycleStore[0];
    const end = new Date(after.endDate);
    const today = getRiyadhCalendarDayUtc();
    expect(end.getTime()).toBeGreaterThanOrEqual(today.getTime());
    expect(after.rewards).toHaveLength(14);
  });
});
