import { Test, TestingModule } from '@nestjs/testing';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { DailyRewardService } from './daily-reward.service';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameDataService } from '../gameData/gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import {
  DAILY_REWARD_TZ,
  getRiyadhCalendarDayUtc,
} from './utils/daily-reward-date.util';

dayjs.extend(utc);
dayjs.extend(timezone);

function buildExpiredCycle(days = 21) {
  const end = dayjs()
    .tz(DAILY_REWARD_TZ)
    .startOf('day')
    .subtract(1, 'day')
    .utc()
    .toDate();
  const start = dayjs(end)
    .subtract(days - 1, 'day')
    .toDate();
  const rewards = Array.from({ length: days }, (_, i) => ({
    date: dayjs(start).add(i, 'day').toDate(),
    rewardIds: [`rid-${i}`],
    rewardTitleText: { en: 'Coins', ar: 'Coins' },
    rewardAmtText: { en: '100 Coins', ar: '100' },
  }));
  return {
    _id: 'cycle-expired',
    isActive: true,
    startDate: start,
    endDate: end,
    displayName: 'TestCycle',
    rewards,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('DailyRewardService.getActiveCycle renew', () => {
  let service: DailyRewardService;

  const dailyRewardRepo = {
    getActiveOne: jest.fn(),
    findById: jest.fn(),
    findAll: jest.fn(),
    update: jest.fn(),
    deactiveOthers: jest.fn(),
  };

  const redisService = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
    delPattern: jest.fn(),
  };

  const localService = {
    translate: jest.fn((_t: unknown, _lang: Language) => 'translated'),
    translateByI18: jest.fn((_key: string, _lang: Language) => 'translated'),
  };

  beforeEach(async () => {
    // resetAllMocks also drains queued mockResolvedValueOnce values; in Jest 30
    // it restores the implementations passed to jest.fn() above.
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DailyRewardService,
        { provide: DailyRewardRepository, useValue: dailyRewardRepo },
        { provide: RedisService, useValue: redisService },
        { provide: LocalizationService, useValue: localService },
        { provide: GameDataService, useValue: {} },
      ],
    }).compile();

    service = module.get(DailyRewardService);

    redisService.get.mockResolvedValue(null);
    redisService.set.mockResolvedValue(undefined);
    redisService.del.mockResolvedValue(undefined);
    redisService.delPattern.mockResolvedValue(undefined);
    dailyRewardRepo.deactiveOthers.mockResolvedValue(undefined);
    dailyRewardRepo.update.mockResolvedValue({});
  });

  it('reuses expired cycle with rolled dates when no next cycle exists', async () => {
    const expired = buildExpiredCycle(21);
    const today = getRiyadhCalendarDayUtc();

    const rolledRewards = Array.from({ length: 21 }, (_, i) => ({
      ...expired.rewards[i],
      date: dayjs(expired.endDate)
        .add(i + 1, 'day')
        .toDate(),
    }));
    const renewed = {
      ...expired,
      startDate: rolledRewards[0].date,
      endDate: rolledRewards[20].date,
      rewards: rolledRewards,
    };

    dailyRewardRepo.getActiveOne
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(renewed);
    dailyRewardRepo.findAll.mockResolvedValue([expired]);
    dailyRewardRepo.findById.mockResolvedValue(expired);

    const result = await service.getActiveCycle(Language.ENGLISH);

    expect(dailyRewardRepo.update).toHaveBeenCalled();
    const updatePayload = dailyRewardRepo.update.mock.calls[0][1];
    const expectedStart = new Date(expired.endDate);
    expectedStart.setUTCHours(0, 0, 0, 0);
    expectedStart.setTime(expectedStart.getTime() + 24 * 60 * 60 * 1000);
    expect(updatePayload.startDate.getTime()).toBe(expectedStart.getTime());
    expect(updatePayload.endDate.getTime()).toBeGreaterThanOrEqual(
      today.getTime(),
    );
    expect(result.data._id).toBe('cycle-expired');
    expect(result.data.rewards).toHaveLength(7);
  });

  it('activates next cycle when one exists after current endDate', async () => {
    const expired = buildExpiredCycle(7);
    const nextStart = dayjs(expired.endDate).add(1, 'day').toDate();
    const nextRewards = Array.from({ length: 7 }, (_, i) => ({
      date: dayjs(nextStart).add(i, 'day').toDate(),
      rewardIds: [`n-${i}`],
      rewardTitleText: { en: 'XP', ar: 'XP' },
      rewardAmtText: { en: '200 XP', ar: '200' },
    }));
    const nextCycle = {
      _id: 'cycle-next',
      isActive: false,
      startDate: nextStart,
      endDate: nextRewards[6].date,
      displayName: 'Next',
      rewards: nextRewards,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const activated = { ...nextCycle, isActive: true };

    dailyRewardRepo.getActiveOne
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(activated);
    dailyRewardRepo.findAll.mockResolvedValue([expired, nextCycle]);
    dailyRewardRepo.findById.mockResolvedValue(nextCycle);

    const result = await service.getActiveCycle(Language.ENGLISH);

    expect(dailyRewardRepo.update).toHaveBeenCalledWith('cycle-next', {
      isActive: true,
    });
    expect(result.data._id).toBe('cycle-next');
  });

  it('does not throw expired when reuse succeeds', async () => {
    const expired = buildExpiredCycle(7);
    const rolledRewards = Array.from({ length: 7 }, (_, i) => ({
      ...expired.rewards[i],
      date: dayjs(expired.endDate)
        .add(i + 1, 'day')
        .toDate(),
    }));
    const renewed = {
      ...expired,
      startDate: rolledRewards[0].date,
      endDate: rolledRewards[6].date,
      rewards: rolledRewards,
    };

    dailyRewardRepo.getActiveOne
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(renewed);
    dailyRewardRepo.findAll.mockResolvedValue([expired]);
    dailyRewardRepo.findById.mockResolvedValue(expired);

    await expect(
      service.getActiveCycle(Language.ENGLISH),
    ).resolves.toBeDefined();
  });
});
