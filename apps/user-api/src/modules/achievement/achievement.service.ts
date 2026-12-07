import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import { Achievement } from './schemas/achievement.schema';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { AchievementTaskKey } from './types/achievement.type';
import { ACHIEVEMENT_CATALOG_SEED } from './constants/achievement-catalog.seed';
import { GamemodeService } from '../gamemode/gamemode.service';
import { AssetDataService } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { GameDataService } from '../gameData/gameData.service';
import { Types } from 'mongoose';

@Injectable()
export class AchievementService implements OnModuleInit {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    private readonly redisService: RedisService,
    private readonly gamemodeService: GamemodeService,
    private readonly assetDataService: AssetDataService,
    private readonly gameDataService: GameDataService,
  ) {}

  /** Bootstraps module data on Nest startup. */
  async onModuleInit() {
    try {
      await this.findAll();
    } catch (error) {
      console.log(error);
      // process.exit(1);
    }
  }

  /** Drops cached catalog/list keys. */
  private async clearCatalogCache() {
    await this.redisService.del('achievement:all');
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Achievement> }> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `achievement:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<Achievement> = JSON.parse(getDataFromRedis);
          return { data };
        }
      }

      const findDoc = await this.achievementRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`achievement:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Queries records by By Task Key. */
  async findByTaskKey(
    taskKey: AchievementTaskKey,
  ): Promise<MongoEntity<Achievement> | null> {
    const all = await this.findAll();
    return all.data.find((a) => a.taskKey === taskKey) ?? null;
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Achievement>[] }> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(`achievement:all`);

        if (getDataFromRedis) {
          const data: MongoEntity<Achievement>[] = JSON.parse(getDataFromRedis);
          return { data };
        }
      }

      const findDocs = await this.achievementRepo.findAll(projection);

      if (!projection) {
        await this.redisService.set(`achievement:all`, findDocs);
      }

      return { data: findDocs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Rebuilds the 7-family catalog from seed constants.
   * Resolves reward assets by English name → GameData.rewardId.
   */
  async seedCatalog(): Promise<{
    ok: boolean;
    count: number;
    missingRewards: string[];
  }> {
    const rewardAssets = await this.assetDataService.findByType(
      AssetType.PLAYER_TITLE,
    );

    const rewardByEnName = new Map<string, (typeof rewardAssets)[0]>();
    for (const asset of rewardAssets) {
      const en = asset.assetName?.en?.trim();
      if (en) rewardByEnName.set(en.toLowerCase(), asset);
    }

    const gameDataRows = await this.gameDataService.findByAssetRefIds(
      rewardAssets.map((a) => String(a._id)),
    );
    const gameDataByAssetRef = new Map(
      gameDataRows.map((g) => [String(g.assetRefId), g]),
    );

    const missingRewards: string[] = [];

    for (const family of ACHIEVEMENT_CATALOG_SEED) {
      for (const tier of family.tiers) {
        const asset = rewardByEnName.get(tier.rewardAssetNameEn.toLowerCase());
        if (!asset) {
          missingRewards.push(tier.rewardAssetNameEn);
          continue;
        }
        if (!gameDataByAssetRef.get(String(asset._id))) {
          missingRewards.push(`${tier.rewardAssetNameEn} (missing GameData)`);
        }
      }
    }

    if (missingRewards.length) {
      throw new BadRequestException({
        message:
          'Cannot seed achievement catalog — missing reward assets or GameData',
        missingRewards,
      });
    }

    const docs: Array<Partial<Achievement> & { taskKey: AchievementTaskKey }> =
      [];

    for (const family of ACHIEVEMENT_CATALOG_SEED) {
      const mode = await this.gamemodeService.findByIdentity(
        family.gameModeIdentity,
      );

      const tiers = family.tiers.map((tier) => {
        const asset = rewardByEnName.get(tier.rewardAssetNameEn.toLowerCase())!;
        const reward = gameDataByAssetRef.get(String(asset._id))!;

        return {
          tier: tier.tier,
          requiredAmount: tier.requiredAmount,
          requiredTask: tier.requiredTask,
          rewardId: new Types.ObjectId(String(reward._id)),
        };
      });

      docs.push({
        taskKey: family.taskKey,
        name: family.name,
        requiredTask: family.requiredTask,
        gameMode: new Types.ObjectId(String(mode._id)),
        tiers,
      });
    }

    await this.achievementRepo.replaceAll(docs);
    await this.clearCatalogCache();

    return { ok: true, count: docs.length, missingRewards: [] };
  }
}
