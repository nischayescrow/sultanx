import { BadRequestException, GoneException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Types } from 'mongoose';
import { UserDailyRewardService } from './userDailyRewardService.service';
import { DailyRewardService } from './daily-reward.service';
import { RewardProgressService } from './reward-progress.service';
import { UserService } from '../user/user.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { QueueService } from '../queue/queue.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { DailyCalendarService } from './daily-calendar.service';
import { RemoteConfigService } from '../config/config.service';

describe('UserDailyRewardService.claimReward (legacy bumper) concurrency', () => {
  let service: UserDailyRewardService;

  const progressId = '507f1f77bcf86cd799439011';
  const userId = '507f1f77bcf86cd799439012';
  const rewardId = '507f1f77bcf86cd799439013';

  const rewardProgressService = {
    findByUserId: jest.fn(),
    tryReserveClaim: jest.fn(),
    releaseClaim: jest.fn(),
    updateById: jest.fn(),
  };

  const dailyRewardService = {
    getActiveCycle: jest.fn(),
  };

  const gameDataService = {
    getGameAndAssetFullDocs: jest.fn(),
  };

  const gameDataTrxnService = {
    grantInventoryCredits: jest.fn(),
    createAuditOnlyMany: jest.fn(),
  };

  const levelProgressService = {
    updatePlayerLevel: jest.fn(),
  };

  const queueService = {
    addJob: jest.fn(),
  };

  const dailyCalendar = {
    claim: jest.fn(),
  };

  const remoteConfig = {
    get: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserDailyRewardService,
        { provide: DailyRewardService, useValue: dailyRewardService },
        { provide: RewardProgressService, useValue: rewardProgressService },
        { provide: UserService, useValue: {} },
        { provide: GameDataService, useValue: gameDataService },
        { provide: GameDataTrxnService, useValue: gameDataTrxnService },
        {
          provide: GameSettingService,
          useValue: {
            getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
          },
        },
        {
          provide: LocalizationService,
          useValue: {
            translateByI18: jest.fn(() => 'Reward claimed successfully!'),
          },
        },
        { provide: RedisService, useValue: {} },
        { provide: LevelProgressService, useValue: levelProgressService },
        { provide: QueueService, useValue: queueService },
        { provide: DailyCalendarService, useValue: dailyCalendar },
        { provide: RemoteConfigService, useValue: remoteConfig },
      ],
    }).compile();

    service = module.get(UserDailyRewardService);

    rewardProgressService.findByUserId.mockResolvedValue({
      data: {
        _id: progressId,
        // Five days claimed: eligible for the legacy bumper.
        claimStateMask: 0b11111,
        currentDay: 6,
        bumperRewardClaimed: false,
      },
    });

    dailyRewardService.getActiveCycle.mockResolvedValue({
      data: {
        rewards: [
          {
            reward_ids: [],
            bumper_reward: {
              bumper_reward_ids: [new Types.ObjectId(rewardId)],
            },
          },
        ],
      },
    });

    gameDataService.getGameAndAssetFullDocs.mockResolvedValue([
      {
        assetData: {
          assetName: { en: 'Coins' },
          assetType: AssetType.CURRENCY,
          assetId: 1,
          description: null,
        },
        gameData: {
          quantity: 100,
          isConsumable: true,
          isTradable: false,
          expiresAt: undefined,
        },
      },
    ]);

    queueService.addJob.mockResolvedValue(undefined);
    remoteConfig.get.mockResolvedValue({ legacy_bumper: true });
  });

  it('a day claim goes to the GDD calendar, not the legacy grant', async () => {
    dailyCalendar.claim.mockResolvedValueOnce({ claim_id: 'c1' });

    const res = await service.claimReward(userId, false);

    expect(dailyCalendar.claim).toHaveBeenCalledWith(userId, Language.ENGLISH);
    expect(res).toEqual({
      message: 'Reward claimed successfully!',
      data: { claim_id: 'c1' },
    });
    expect(rewardProgressService.tryReserveClaim).not.toHaveBeenCalled();
    expect(gameDataTrxnService.grantInventoryCredits).not.toHaveBeenCalled();
  });

  it('the bumper is 410 BUMPER_REMOVED once legacy_bumper is off', async () => {
    remoteConfig.get.mockResolvedValueOnce({ legacy_bumper: false });

    await expect(service.claimReward(userId, true)).rejects.toBeInstanceOf(
      GoneException,
    );
    expect(rewardProgressService.tryReserveClaim).not.toHaveBeenCalled();
  });

  it('reserves claim before granting inventory', async () => {
    rewardProgressService.tryReserveClaim.mockResolvedValueOnce({
      _id: progressId,
      bumperRewardClaimed: true,
    });
    gameDataTrxnService.grantInventoryCredits.mockResolvedValueOnce(undefined);

    await service.claimReward(userId, true);

    expect(rewardProgressService.tryReserveClaim).toHaveBeenCalledWith(
      progressId,
      expect.objectContaining({ isBumper: true }),
    );
    expect(gameDataTrxnService.grantInventoryCredits).toHaveBeenCalled();
    const reserveOrder =
      rewardProgressService.tryReserveClaim.mock.invocationCallOrder[0];
    const grantOrder =
      gameDataTrxnService.grantInventoryCredits.mock.invocationCallOrder[0];
    expect(reserveOrder).toBeLessThan(grantOrder);
  });

  it('rejects when concurrent reserve loses the race', async () => {
    rewardProgressService.tryReserveClaim.mockResolvedValueOnce(null);

    await expect(service.claimReward(userId, true)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(gameDataTrxnService.grantInventoryCredits).not.toHaveBeenCalled();
  });

  it('releases reserved claim when grant fails', async () => {
    rewardProgressService.tryReserveClaim.mockResolvedValueOnce({
      _id: progressId,
      bumperRewardClaimed: true,
    });
    gameDataTrxnService.grantInventoryCredits.mockRejectedValueOnce(
      new Error('inventory grant failed'),
    );
    rewardProgressService.releaseClaim.mockResolvedValueOnce({
      _id: progressId,
      bumperRewardClaimed: false,
    });

    await expect(service.claimReward(userId, true)).rejects.toThrow(
      'inventory grant failed',
    );
    expect(rewardProgressService.releaseClaim).toHaveBeenCalledWith(
      progressId,
      { isBumper: true, day: 6 },
    );
  });

  it('only one of two parallel claims grants inventory', async () => {
    let reserved = false;
    rewardProgressService.tryReserveClaim.mockImplementation(async () => {
      if (reserved) return null;
      reserved = true;
      return { _id: progressId, bumperRewardClaimed: true };
    });
    gameDataTrxnService.grantInventoryCredits.mockResolvedValue(undefined);

    const [a, b] = await Promise.allSettled([
      service.claimReward(userId, true),
      service.claimReward(userId, true),
    ]);

    const successes = [a, b].filter((r) => r.status === 'fulfilled');
    const failures = [a, b].filter((r) => r.status === 'rejected');

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].status).toBe('rejected');
    if (failures[0].status === 'rejected') {
      expect(failures[0].reason).toBeInstanceOf(BadRequestException);
    }
    expect(gameDataTrxnService.grantInventoryCredits).toHaveBeenCalledTimes(1);
  });
});
