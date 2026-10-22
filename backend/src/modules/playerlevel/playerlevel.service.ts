import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { Language, MongoEntity } from '../../types/common.type';
import { GameDataService } from '../game-data/game-data.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import {
  CreatePlayerlevelDto,
  UpdatePlayerlevelDto,
} from './dto/create-playerlevel.dto';
import { PlayerLevelRepository } from './repositories/playerlevel.repository';
import { PlayerLevel, PlayerLevelStatus } from './schemas/playerLevel.schema';
import {
  PlayerLevelDoc,
  PlayerLevelFindAllResType,
  PlayerLevelPayload,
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

  async create(createPlayerlevelDto: CreatePlayerlevelDto) {
    const level = createPlayerlevelDto.level;
    const existingLevel = await this.playerLevelRepo.findByLevelNo(level);

    if (existingLevel) {
      throw new BadRequestException('Player level already exists!');
    }

    await this.gameDataService.findById(createPlayerlevelDto.rewardId.trim());

    const displayName = createPlayerlevelDto.displayName.trim();
    const payload: PlayerLevelPayload = {
      level,
      xpToLevel: createPlayerlevelDto.xpToLevel,
      displayName: {
        en: displayName,
        ar: await this.localService.translateText(displayName, Language.ARABIC),
      },
      rewardId: new Types.ObjectId(createPlayerlevelDto.rewardId.trim()),
      status: createPlayerlevelDto.status ?? PlayerLevelStatus.NOTACTIVE,
    };

    await this.playerLevelRepo.create(payload);
    // DriftGame also caches "not found" for a level number, so clear it too.
    await this.invalidateCaches(undefined, payload.level);

    return {
      message: 'Player level created successfully',
    };
  }

  async updateById(id: string, updatePlayerlevelDto: UpdatePlayerlevelDto) {
    const playerLevelId = id.trim();
    const current = await this.playerLevelRepo.findById(playerLevelId);
    const payload: Partial<PlayerLevelPayload> = {};

    if (updatePlayerlevelDto.level !== undefined) {
      const existingLevel = await this.playerLevelRepo.findByLevelNo(
        updatePlayerlevelDto.level,
      );

      if (existingLevel && String(existingLevel._id) !== playerLevelId) {
        throw new BadRequestException('Player level already exists!');
      }

      payload.level = updatePlayerlevelDto.level;
    }

    if (updatePlayerlevelDto.xpToLevel !== undefined) {
      payload.xpToLevel = updatePlayerlevelDto.xpToLevel;
    }

    if (updatePlayerlevelDto.rewardId !== undefined) {
      await this.gameDataService.findById(updatePlayerlevelDto.rewardId.trim());
      payload.rewardId = new Types.ObjectId(
        updatePlayerlevelDto.rewardId.trim(),
      );
    }

    if (updatePlayerlevelDto.displayName !== undefined) {
      const displayName = updatePlayerlevelDto.displayName.trim();
      payload.displayName = {
        en: displayName,
        ar: await this.localService.translateText(displayName, Language.ARABIC),
      };
    }

    if (updatePlayerlevelDto.status !== undefined) {
      payload.status = updatePlayerlevelDto.status;
    }

    await this.playerLevelRepo.update(playerLevelId, payload);
    await this.invalidateCaches(playerLevelId, current.level);
    if (payload.level !== undefined && payload.level !== current.level) {
      await this.invalidateCaches(undefined, payload.level);
    }

    return {
      message: 'Player level updated successfully',
    };
  }

  async deleteById(id: string) {
    const playerLevelId = id.trim();
    const current = await this.playerLevelRepo.findById(playerLevelId);
    await this.playerLevelRepo.deleteById(playerLevelId);
    await this.invalidateCaches(playerLevelId, current.level);

    return {
      message: 'Player level deleted successfully',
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

  private async invalidateCaches(id?: string, level?: number): Promise<void> {
    await Promise.all([
      id ? this.redisService.del(`playerLevelData:${id}`) : Promise.resolve(),
      level !== undefined
        ? this.redisService.delPattern(`playerLevelData:level:${level}:lang:*`)
        : Promise.resolve(),
      this.redisService.delPattern('playerLevelData:all:lang:*'),
    ]);
  }
}
