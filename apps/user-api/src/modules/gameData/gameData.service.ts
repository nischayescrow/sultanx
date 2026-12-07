import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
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
import { Types } from 'mongoose';

@Injectable()
export class GameDataService {
  private readonly logger = new Logger(GameDataService.name);

  constructor(
    private readonly gameDataRepo: GameDataRepository,
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  /** Redis key variant that optionally includes combo bundle children. */
  private cacheKey(id: string, includeComboItems: boolean) {
    return includeComboItems ? `gameData:${id}:combo` : `gameData:${id}`;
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
      if (!projection && id && Types.ObjectId.isValid(id)) {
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
      this.logger.error(`findById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /** Joins one GameData reward with its localized AssetData row. */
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
      this.logger.error(
        `getGameAndAssetData failed reward_id=${reward_id}: ${error}`,
      );
      throw error;
    }
  }

  /** Loads GameData rows pointing at the given AssetData Mongo ids. */
  async findByAssetRefIds(
    assetRefIds: string[],
  ): Promise<MongoEntity<GameData>[]> {
    return await this.gameDataRepo.findByAssetRefIds(assetRefIds);
  }

  /**
   * Batch load GameData by ids: Redis MGET → Mongo `$in` for misses → write-through.
   * Missing ids are omitted from the map (does not throw).
   */
  async findManyByIds(
    ids: string[],
    includeComboItems = false,
  ): Promise<Map<string, MongoEntity<GameData>>> {
    const result = new Map<string, MongoEntity<GameData>>();
    const uniqueIds = [
      ...new Set(ids.filter((id) => !!id && Types.ObjectId.isValid(id))),
    ];
    if (!uniqueIds.length) return result;

    const redisKeys = uniqueIds.map((id) =>
      this.cacheKey(id, includeComboItems),
    );
    const cached = await this.redisService.mget(redisKeys);
    const missingIds: string[] = [];

    uniqueIds.forEach((id, index) => {
      const raw = cached[index];
      if (!raw) {
        missingIds.push(id);
        return;
      }
      try {
        result.set(id, JSON.parse(raw) as MongoEntity<GameData>);
      } catch {
        missingIds.push(id);
      }
    });

    if (!missingIds.length) return result;

    const loaded = await this.gameDataRepo.findByIds(
      missingIds,
      includeComboItems,
    );

    if (loaded.length) {
      await this.redisService.setMany(
        loaded.map((doc) => ({
          key: this.cacheKey(String(doc._id), includeComboItems),
          data: doc,
        })),
      );

      for (const doc of loaded) {
        result.set(String(doc._id), doc);
      }
    }

    return result;
  }

  /** Maps reward ids to asset type/id without full document hydration when possible. */
  async getAssetInfoByGameDataIds(
    rewardIds: string[],
  ): Promise<Map<string, GameDataAssetInfoType>> {
    try {
      const uniqueIds = [...new Set(rewardIds.filter(Boolean))];
      if (!uniqueIds.length) return new Map();

      // Prefer Redis-backed GameData + AssetData; avoid Mongo $lookup on hot paths.
      const gameDataById = await this.findManyByIds(uniqueIds);
      const assetRefIds = [
        ...new Set(
          [...gameDataById.values()]
            .map((g) => (g.assetRefId ? String(g.assetRefId) : ''))
            .filter(Boolean),
        ),
      ];

      const assetsById =
        await this.assetDataService.fetchFullDocsByMongoIds(assetRefIds);

      const result = new Map<string, GameDataAssetInfoType>();
      for (const [gameDataId, gameData] of gameDataById) {
        if (!gameData.assetRefId) continue;
        const asset = assetsById.get(String(gameData.assetRefId));
        if (!asset) continue;
        result.set(gameDataId, {
          gameDataId,
          assetType: asset.assetType,
          assetId: asset.assetId,
        });
      }

      // Any ids still missing (corrupt refs / deleted assets) — last-resort aggregate.
      if (result.size < uniqueIds.length) {
        const missing = uniqueIds.filter((id) => !result.has(id));
        if (missing.length) {
          const rows =
            await this.gameDataRepo.findByIdsWithAssetData(missing);
          for (const row of rows) {
            result.set(row.gameDataId, row);
          }
        }
      }

      return result;
    } catch (error) {
      this.logger.error(`getAssetInfoByGameDataIds failed: ${error}`);
      throw error;
    }
  }

  /** Single reward fetch returning full GameData and AssetData documents. */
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
      this.logger.error(
        `getGameAndAssetFullDoc failed reward_id=${reward_id}: ${error}`,
      );
      throw error;
    }
  }

  /**
   * Batch load GameData + AssetData full docs (Redis MGET → Mongo `$in`).
   * Preserves input order. Throws if any id or its asset is missing.
   */
  async getGameAndAssetFullDocs(
    rewardIds: string[],
  ): Promise<GetGameAssetFullDataType[]> {
    try {
      if (!rewardIds.length) return [];

      const gameDataById = await this.findManyByIds(rewardIds);
      const assetRefIds = [
        ...new Set(
          [...gameDataById.values()]
            .map((g) => (g.assetRefId ? String(g.assetRefId) : ''))
            .filter(Boolean),
        ),
      ];

      const assetsById =
        await this.assetDataService.fetchFullDocsByMongoIds(assetRefIds);

      return rewardIds.map((id) => {
        const gameData = gameDataById.get(String(id));
        if (!gameData) {
          throw new NotFoundException(`GameData ${id} not found`);
        }
        if (!gameData.assetRefId) {
          throw new BadRequestException(
            `GameData ${id} is missing assetRefId`,
          );
        }

        const assetData = assetsById.get(String(gameData.assetRefId));
        if (!assetData) {
          throw new NotFoundException(`Reward asset not found for id ${id}`);
        }

        return { gameData, assetData };
      });
    } catch (error) {
      this.logger.error(`getGameAndAssetFullDocs failed: ${error}`);
      throw error;
    }
  }

  /** Default starter rewards from catalog (populated asset refs). */
  async getAllDefaultAsset(
    projection?: MongoProjection,
    includeComboItems = false,
  ): Promise<GameDataPopDocType[]> {
    try {
      return await this.gameDataRepo.getAllDefaultAssets(
        projection,
        includeComboItems,
      );
    } catch (error) {
      this.logger.error(`getAllDefaultAsset failed: ${error}`);
      throw error;
    }
  }

  /** Paginated listing of all GameData documents. */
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
      this.logger.error(`findAll failed: ${error}`);
      throw error;
    }
  }
}
