import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { MongoEntity } from '../../types/common.type';
import { GameDataService } from '../game-data/game-data.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { PlayerLevelRepository } from './repositories/playerlevel.repository';
import { PlayerLevel } from './schemas/playerLevel.schema';
import {
  PlayerLevelDoc,
  PlayerLevelFindAllResType,
  PlayerLevelResDoc,
} from './types/playerLevel.type';

@Injectable()
export class PlayerlevelService {
  constructor(
    private readonly playerLevelRepo: PlayerLevelRepository,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string): Promise<{ data: PlayerLevelDoc }> {
    const playerLevel = await this.playerLevelRepo.findById(id.trim());

    return {
      data: this.toFullDocument(playerLevel),
    };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<PlayerLevelFindAllResType> {
    const playerLevels = await this.playerLevelRepo.findAll(limit, page, all);

    return {
      data: await Promise.all(
        playerLevels.data.map((playerLevel) =>
          this.toEnglishDocument(playerLevel),
        ),
      ),
      total: playerLevels.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<PlayerLevelFindAllResType> {
    const playerLevels = await this.playerLevelRepo.search(
      text.trim(),
      limit,
      page,
    );

    return {
      data: await Promise.all(
        playerLevels.data.map((playerLevel) =>
          this.toEnglishDocument(playerLevel),
        ),
      ),
      total: playerLevels.total,
      page,
      limit,
    };
  }

  async getLinkedRewardNames(gameDataId: string): Promise<string[]> {
    return this.playerLevelRepo.findNamesByRewardId(gameDataId.trim());
  }

  private toFullDocument(
    playerLevel: MongoEntity<PlayerLevel>,
  ): PlayerLevelDoc {
    return {
      id: String(playerLevel._id),
      level: playerLevel.level,
      displayName: playerLevel.displayName,
      xpToLevel: playerLevel.xpToLevel,
      rewardId: String(playerLevel.rewardId),
      status: playerLevel.status,
      createdAt: playerLevel.createdAt,
      updatedAt: playerLevel.updatedAt,
    };
  }

  private async toEnglishDocument(
    playerLevel: MongoEntity<PlayerLevel>,
  ): Promise<PlayerLevelResDoc> {
    const reward = await this.getRewardDetails(String(playerLevel.rewardId));

    return {
      id: String(playerLevel._id),
      level: playerLevel.level,
      displayName: playerLevel.displayName.en,
      xpToLevel: playerLevel.xpToLevel,
      rewardId: String(playerLevel.rewardId),
      rewardName: reward.rewardName,
      quantity: reward.quantity,
      status: playerLevel.status,
      createdAt: playerLevel.createdAt,
      updatedAt: playerLevel.updatedAt,
    };
  }

  private async getRewardDetails(
    rewardId: string,
  ): Promise<{ rewardName: string; quantity: number }> {
    const gameData = await this.gameDataService.findById(rewardId);

    return {
      rewardName: gameData.data.assetData.assetName.en,
      quantity: gameData.data.quantity,
    };
  }
}
