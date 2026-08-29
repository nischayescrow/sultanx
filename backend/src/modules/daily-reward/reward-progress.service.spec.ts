import { Test, TestingModule } from '@nestjs/testing';
import { RewardProgressService } from './reward-progress.service';
import { RewardProgressRepository } from './repository/reward-progress.repository';
import { DailyRewardService } from './daily-reward.service';
import { RedisService } from '../redis/redis.service';

function utcMidnight(offsetDays = 0): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d;
}

function buildCycleRewards(todayOffsetInCycle = 0) {
  // 7-day cycle; today sits at index `todayOffsetInCycle` (0-based)
  return Array.from({ length: 7 }, (_, i) => ({
    date: utcMidnight(i - todayOffsetInCycle),
  }));
}

describe('RewardProgressService.resetAllUserDailyReward', () => {
  let service: RewardProgressService;

  const rewardProgressRepo = {
    findAll: jest.fn(),
    update: jest.fn(),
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
        { provide: RedisService, useValue: redisService },
      ],
    }).compile();

    service = module.get(RewardProgressService);

    dailyRewardService.getActiveCycle.mockResolvedValue({
      data: {
        _id: 'cycle1',
        endDate: utcMidnight(6),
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

  it('uses cycle-derived currentDay (not 1) when lastClaimedAt is more than 7 days ago', async () => {
    rewardProgressRepo.findAll.mockResolvedValue([
      {
        id: 'prog1',
        currentDay: 2,
        claimStateMask: 0b111,
        lastClaimedAt: utcMidnight(-10),
      },
    ]);

    await service.resetAllUserDailyReward();

    expect(rewardProgressRepo.update).toHaveBeenCalledWith('prog1', {
      currentDay: 4,
      claimStateMask: 0,
    });
  });

  it('still clears claimStateMask when inactive for more than 7 days even if user was on day 7', async () => {
    rewardProgressRepo.findAll.mockResolvedValue([
      {
        id: 'prog2',
        currentDay: 7,
        claimStateMask: 0b1111111,
        lastClaimedAt: utcMidnight(-14),
      },
    ]);

    await service.resetAllUserDailyReward();

    expect(rewardProgressRepo.update).toHaveBeenCalledWith('prog2', {
      currentDay: 4,
      claimStateMask: 0,
    });
  });

  it('preserves claimStateMask when gap is under 7 days and user is before day 7', async () => {
    rewardProgressRepo.findAll.mockResolvedValue([
      {
        id: 'prog3',
        currentDay: 5,
        claimStateMask: 0b10101,
        lastClaimedAt: utcMidnight(-3),
      },
    ]);

    await service.resetAllUserDailyReward();

    expect(rewardProgressRepo.update).toHaveBeenCalledWith('prog3', {
      currentDay: 4,
      claimStateMask: 0b10101,
    });
  });

  it('resets to day 1 only when gap is under 7 days and user already reached day 7', async () => {
    rewardProgressRepo.findAll.mockResolvedValue([
      {
        id: 'prog4',
        currentDay: 7,
        claimStateMask: 0b1111111,
        lastClaimedAt: utcMidnight(-2),
      },
    ]);

    await service.resetAllUserDailyReward();

    expect(rewardProgressRepo.update).toHaveBeenCalledWith('prog4', {
      currentDay: 1,
      claimStateMask: 0,
    });
  });
});
