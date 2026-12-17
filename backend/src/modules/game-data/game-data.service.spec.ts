import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AchievementService } from '../achievement/achievement.service';
import { AssetDataService } from '../asset-data/asset-data.service';
import { DailyRewardService } from '../daily-reward/daily-reward.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { RedisService } from '../redis/redis.service';
import { StoreService } from '../store/store.service';
import { GameDataService } from './game-data.service';
import { GameDataRepository } from './repositories/gameData.repository';

/** BF68 item 18: staff can no longer delete an old Store row, so the delete refusal says so. */
describe('GameDataService delete with an old Store row (BF68 item 18)', () => {
  let service: GameDataService;
  const repo = {
    deleteById: jest.fn(),
    findById: jest.fn(),
    update: jest.fn(),
  };
  const store = { isLinkedByGameDataId: jest.fn() };
  const achievements = { getLinkedRewardNames: jest.fn() };
  const empty = {
    getLinkedRewardNames: jest.fn().mockResolvedValue([]),
    getLinkedGameDataNames: jest.fn().mockResolvedValue([]),
  };
  const redis = {
    del: jest.fn(),
    delPattern: jest.fn(),
    set: jest.fn(),
    get: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GameDataService,
        { provide: GameDataRepository, useValue: repo },
        { provide: AssetDataService, useValue: {} },
        { provide: RedisService, useValue: redis },
        { provide: AchievementService, useValue: achievements },
        { provide: DailyRewardService, useValue: empty },
        { provide: PlayerlevelService, useValue: empty },
        { provide: PlayerRankService, useValue: empty },
        { provide: StoreService, useValue: store },
      ],
    }).compile();
    service = module.get(GameDataService);
    achievements.getLinkedRewardNames.mockResolvedValue([]);
    empty.getLinkedRewardNames.mockResolvedValue([]);
    empty.getLinkedGameDataNames.mockResolvedValue([]);
  });

  it('deleting stays refused while an old Store row points at it; the text tells staff to deactivate, not to delete the row', async () => {
    store.isLinkedByGameDataId.mockResolvedValue(true);
    const err = await service.deleteById('g1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).message).toMatch(
      /Deactivate the game data/,
    );
    expect((err as BadRequestException).message).not.toMatch(
      /Delete the linked store item/,
    );
    expect(repo.deleteById).not.toHaveBeenCalled();
  });

  describe('deactivating (BF68 item 18)', () => {
    beforeEach(() => {
      repo.findById.mockResolvedValue({ _id: 'g1', isActive: true });
      repo.update.mockResolvedValue({ _id: 'g1', isActive: false });
      // an old Store row points at it, active
      store.isLinkedByGameDataId.mockResolvedValue(true);
    });

    it('game data with an active old Store row can be deactivated', async () => {
      await expect(
        service.updateById('g1', { isActive: false } as never),
      ).resolves.toEqual({ message: 'Game data updated successfully' });
      expect(repo.update).toHaveBeenCalledWith(
        'g1',
        expect.objectContaining({ isActive: false }),
      );
    });

    it('game data used as a reward is still refused', async () => {
      achievements.getLinkedRewardNames.mockResolvedValue(['First Win']);
      await expect(
        service.updateById('g1', { isActive: false } as never),
      ).rejects.toThrow(/used as a reward.*First Win/);
      expect(repo.update).not.toHaveBeenCalled();
    });
  });
});
