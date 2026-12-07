import { Test, TestingModule } from '@nestjs/testing';
import { DailyRewardTaskService } from './daily-reward-task.service';
import { RewardProgressService } from '@/modules/daily-reward/reward-progress.service';

describe('DailyRewardTaskService', () => {
  let service: DailyRewardTaskService;

  const rewardProgressService = {
    resetAllUserDailyReward: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DailyRewardTaskService,
        {
          provide: RewardProgressService,
          useValue: rewardProgressService,
        },
      ],
    }).compile();

    service = module.get(DailyRewardTaskService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('succeeds on first attempt without retry', async () => {
    rewardProgressService.resetAllUserDailyReward.mockResolvedValue(undefined);

    await service.updateUserDailyRewardProgress();

    expect(rewardProgressService.resetAllUserDailyReward).toHaveBeenCalledTimes(
      1,
    );
  });

  it('retries up to 3 times then succeeds', async () => {
    rewardProgressService.resetAllUserDailyReward
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce(undefined);

    const run = service.updateUserDailyRewardProgress();
    await jest.runAllTimersAsync();
    await run;

    expect(rewardProgressService.resetAllUserDailyReward).toHaveBeenCalledTimes(
      3,
    );
  });

  it('throws after 3 failed attempts', async () => {
    rewardProgressService.resetAllUserDailyReward.mockRejectedValue(
      new Error('db down'),
    );

    const run = service.updateUserDailyRewardProgress();
    const expectPromise = expect(run).rejects.toThrow('db down');
    await jest.runAllTimersAsync();
    await expectPromise;

    expect(rewardProgressService.resetAllUserDailyReward).toHaveBeenCalledTimes(
      3,
    );
  });
});
