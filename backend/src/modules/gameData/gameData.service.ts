import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import {
  GameDataAssetInfoType,
  GameDataPopDocType,
  GetGameAssetDataType,
  GetGameAssetFullDataType,
} from './types/gameData.type';
import { RedisService } from '../redis/redis.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameDataRepository } from './repositories/gameData.repository';
import { AssetDataService } from '../assetData/assetData.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameData } from './schemas/gameData.schema';
import {
  CreateGameDataDto,
  UpdateGameDataDto,
} from './dto/gameData.dto';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class GameDataService {
  constructor(
    private readonly gameDataRepo: GameDataRepository,
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  private cacheKey(id: string, includeComboItems: boolean) {
    return includeComboItems ? `gameData:${id}:combo` : `gameData:${id}`;
  }

  private async invalidateCache(id: string) {
    await Promise.all([
      this.redisService.del(`gameData:${id}`),
      this.redisService.del(`gameData:${id}:combo`),
    ]);
  }

  /**
   * Default responses omit `comboItems` so reward/level/inventory flows are unchanged.
   * Pass `includeComboItems: true` when pack contents are needed (e.g. store bundles).
   */
  async findById(
    id: string,
    projection?: MongoProjection,
    includeComboItems = false,
  ): Promise<{ data: MongoEntity<GameData> }> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          this.cacheKey(id, includeComboItems),
        );

        if (getDataFromRedis) {
          const data: MongoEntity<GameData> = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findDoc = await this.gameDataRepo.findById(
        id,
        projection,
        includeComboItems,
      );

      if (!projection) {
        await this.redisService.set(
          this.cacheKey(id, includeComboItems),
          findDoc,
        );
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getGameAndAssetData(
    reward_id: string,
    lang: Language,
    gameDataProj?: MongoProjection,
    assetDataProj?: MongoProjection,
    includeComboItems = false,
  ): Promise<GetGameAssetDataType> {
    try {
      const findGameData = await this.findById(
        reward_id,
        gameDataProj,
        includeComboItems,
      );

      if (!findGameData.data.assetRefId) {
        throw new BadRequestException(
          `GameData ${reward_id} is missing assetRefId`,
        );
      }

      const findAssetData = await this.assetDataService.findById(
        String(findGameData.data.assetRefId),
        lang,
        assetDataProj,
      );

      return {
        gameData: findGameData.data,
        assetData: findAssetData.data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByAssetRefIds(
    assetRefIds: string[],
  ): Promise<MongoEntity<GameData>[]> {
    return await this.gameDataRepo.findByAssetRefIds(assetRefIds);
  }

  async getAssetInfoByGameDataIds(
    rewardIds: string[],
  ): Promise<Map<string, GameDataAssetInfoType>> {
    try {
      const uniqueIds = [...new Set(rewardIds.filter(Boolean))];
      const rows = await this.gameDataRepo.findByIdsWithAssetData(uniqueIds);

      return new Map(rows.map((row) => [row.gameDataId, row]));
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getGameAndAssetFullDoc(
    reward_id: string,
    gameDataProj?: MongoProjection,
    assetDataProj?: MongoProjection,
    includeComboItems = false,
  ): Promise<GetGameAssetFullDataType> {
    try {
      const findGameData = await this.findById(
        reward_id,
        gameDataProj,
        includeComboItems,
      );

      if (!findGameData.data.assetRefId) {
        throw new BadRequestException(
          `GameData ${reward_id} is missing assetRefId`,
        );
      }

      const findAssetData = await this.assetDataService.findByIdFullDoc(
        String(findGameData.data.assetRefId),
        assetDataProj,
      );

      return {
        gameData: findGameData.data,
        assetData: findAssetData,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getAllDefaultAsset(
    projection?: MongoProjection,
  ): Promise<GameDataPopDocType[]> {
    try {
      const findDocs = await this.gameDataRepo.getAllDefaultAssets(projection);

      return findDocs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(
    limit = 10,
    page = 0,
    includeComboItems = false,
  ): Promise<{ data: MongoEntity<GameData>[]; total: number }> {
    try {
      return await this.gameDataRepo.findAll(
        limit,
        page,
        undefined,
        includeComboItems,
      );
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createGameDataDto: CreateGameDataDto) {
    try {
      const created = await this.gameDataRepo.create(createGameDataDto);
      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateGameDataDto: UpdateGameDataDto) {
    try {
      const payload = removeUndefined<UpdateGameDataDto>(updateGameDataDto);
      const updated = await this.gameDataRepo.update(id, payload);
      await this.invalidateCache(id);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const deleted = await this.gameDataRepo.delete(id);
      await this.invalidateCache(id);
      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
