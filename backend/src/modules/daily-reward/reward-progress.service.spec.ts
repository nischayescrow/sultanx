import { Test, TestingModule } from '@nestjs/testing';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { RewardProgressService } from './reward-progress.service';
import { RewardProgressRepository } from './repository/reward-progress.repository';
import { DailyRewardService } from './daily-reward.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LxpBoostService } from '../lxp-boost/lxp-boost.service';
import { DailyClaimRepository } from './repository/daily-claim.repository';
import {
  DAILY_REWARD_TZ,
  getRiyadhCalendarDayUtc,
  resolveCurrentDayInCycle,
} from './utils/daily-reward-date.util';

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

function buildCycleRewards(todayOffsetInCycle = 0) {
  return Array.from({ length: 7 }, (_, i) => ({
    date: riyadhDayOffset(i - todayOffsetInCycle),
  }));
}

describe('RewardProgressService.resetAllUserDailyReward', () => {
  let service: RewardProgressService;

  const rewardProgressRepo = {
    findAll: jest.fn(),
    update: jest.fn(),
    tryReserveDayClaim: jest.fn(),
    tryReserveBumperClaim: jest.fn(),
    releaseDayClaim: jest.fn(),
    releaseBumperClaim: jest.fn(),
  };

  const dailyRewardService = {
    getActiveCycle: jest.fn(),
    findByIdFullDoc: jest.fn(),
    getNextCycle: jest.fn(),
    updateById: jest.fn(),
  };

  const redisService = {
    set: jest.fn(),
    del: jest.fn(),
    delLangKeys: jest.fn(),
    delPattern: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RewardProgressService,
        { provide: RewardProgressRepository, useValue: rewardProgressRepo },
        { provide: DailyRewardService, useValue: dailyRewardService },
        { provide: DailyClaimRepository, useValue: {} },
        { provide: LxpBoostService, useValue: {} },
        { provide: RedisService, useValue: redisService },
        {
          provide: LocalizationService,
          useValue: { translateByI18: jest.fn((_k, _l) => 'ok') },
        },
        {
          provide: GameSettingService,
          useValue: { getUserLang: jest.fn().mockResolvedValue('en') },
        },
      ],
    }).compile();

    service = module.get(RewardProgressService);

    dailyRewardService.getActiveCycle.mockResolvedValue({
      data: {
        _id: 'cycle1',
        endDate: riyadhDayOffset(6),
        rewards: buildCycleRewards(3),
      },
    });

    rewardProgressRepo.update.mockImplementation((_id, data) => ({
      _id: _id,
      userId: 'user1',
      ...data,
    }));
    redisService.delPattern.mockResolvedValue(undefined);
  });

  it('updates currentDay from Riyadh calendar and keeps claim progress mid-week', async () => {
    rewardProgressRepo.findAll.mockResolvedValue([
      {
        id: 'prog1',
        currentDay: 2,
        claimStateMask: 0b111,
        bumperRewardClaimed: false,
      },
    ]);

    await service.resetAllUserDailyReward();

    expect(rewardProgressRepo.update).toHaveBeenCalledWith('prog1', {
      currentDay: 4,
      claimStateMask: 0b111,
      bumperRewardClaimed: false,
    });
  });

  it('resets mask and bumper on cycle day 1 (Riyadh week start)', async () => {
    dailyRewardService.getActiveCycle.mockResolvedValue({
      data: {
        _id: 'cycle1',
        endDate: riyadhDayOffset(6),
        rewards: buildCycleRewards(0),
      },
    });

    rewardProgressRepo.findAll.mockResolvedValue([
      {
        id: 'prog2',
        currentDay: 7,
        claimStateMask: 0b1111111,
        bumperRewardClaimed: true,
      },
    ]);

    await service.resetAllUserDailyReward();

    expect(rewardProgressRepo.update).toHaveBeenCalledWith('prog2', {
      currentDay: 1,
      claimStateMask: 0,
      bumperRewardClaimed: false,
    });
  });

  it('skips user updates when no reward date matches today (currentDay < 1)', async () => {
    dailyRewardService.getActiveCycle.mockResolvedValue({
      data: {
        _id: 'cycle1',
        endDate: riyadhDayOffset(6),
        rewards: buildCycleRewards(-10),
      },
    });

    rewardProgressRepo.findAll.mockResolvedValue([
      {
        id: 'prog3',
        currentDay: 3,
        claimStateMask: 0b101,
        bumperRewardClaimed: false,
      },
    ]);

    const errorSpy = jest.spyOn(console, 'error').mockImplementation();

    await service.resetAllUserDailyReward();

    expect(rewardProgressRepo.update).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('RewardProgressService claim reserve', () => {
  let service: RewardProgressService;

  const rewardProgressRepo = {
    tryReserveDayClaim: jest.fn(),
    tryReserveBumperClaim: jest.fn(),
    releaseDayClaim: jest.fn(),
    releaseBumperClaim: jest.fn(),
  };

  const redisService = {
    set: jest.fn(),
    delLangKeys: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RewardProgressService,
        { provide: RewardProgressRepository, useValue: rewardProgressRepo },
        { provide: DailyRewardService, useValue: {} },
        { provide: DailyClaimRepository, useValue: {} },
        { provide: LxpBoostService, useValue: {} },
        { provide: RedisService, useValue: redisService },
        {
          provide: LocalizationService,
          useValue: { translateByI18: jest.fn((_k, _l) => 'ok') },
        },
        {
          provide: GameSettingService,
          useValue: { getUserLang: jest.fn().mockResolvedValue('en') },
        },
      ],
    }).compile();
    service = module.get(RewardProgressService);
  });

  it('tryReserveClaim uses day bit path and write-throughs', async () => {
    const claimedAt = new Date();
    rewardProgressRepo.tryReserveDayClaim.mockResolvedValueOnce({
      _id: 'p1',
      userId: 'u1',
      claimStateMask: 1,
    });

    const result = await service.tryReserveClaim('p1', {
      isBumper: false,
      day: 1,
      claimedAt,
    });

    expect(result).toMatchObject({ claimStateMask: 1 });
    expect(rewardProgressRepo.tryReserveDayClaim).toHaveBeenCalledWith(
      'p1',
      1,
      claimedAt,
    );
    expect(redisService.set).toHaveBeenCalled();
  });

  it('tryReserveClaim returns null without cache write when lost race', async () => {
    rewardProgressRepo.tryReserveBumperClaim.mockResolvedValueOnce(null);

    const result = await service.tryReserveClaim('p1', {
      isBumper: true,
      day: 1,
      claimedAt: new Date(),
    });

    expect(result).toBeNull();
    expect(redisService.set).not.toHaveBeenCalled();
  });
});

describe('daily-reward-date.util', () => {
  it('getRiyadhCalendarDayUtc aligns with reward row at Riyadh midnight window', () => {
    const today = getRiyadhCalendarDayUtc();
    const cycle = buildCycleRewards(0);
    expect(cycle[0].date.getTime()).toBe(today.getTime());
  });

  it('resolveCurrentDayInCycle matches UTC-midnight reward rows at Riyadh midnight', () => {
    // Cycle seeded via GetUTCDate: Aug 30 (Sun) = day 1 … Sept 5 = day 7
    const utcMidnightCycle = Array.from({ length: 7 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 7, 30 + i)),
    }));

    // Cron at Sept 1 00:00 Riyadh (= Aug 31 21:00 UTC)
    const cronInstant = new Date('2026-08-31T21:00:05.000Z');

    expect(resolveCurrentDayInCycle(utcMidnightCycle, cronInstant)).toBe(3);
  });
});
