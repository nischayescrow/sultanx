import {
  BadRequestException,
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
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

  async onModuleInit() {
    try {
      await this.findAll();
    } catch (error) {
      console.log(error);
      // Catalog may be empty before seed — do not crash boot.
    }
  }

  private async clearCatalogCache() {
    await this.redisService.del('achievement:all');
  }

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

  async findByTaskKey(
    taskKey: AchievementTaskKey,
  ): Promise<MongoEntity<Achievement> | null> {
    const all = await this.findAll();
    return all.data.find((a) => a.taskKey === taskKey) ?? null;
  }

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
   * Resolves PLAYER_TITLE assets by English name → GameData.rewardId.
   */
  async seedCatalog(): Promise<{
    ok: boolean;
    count: number;
    missingTitles: string[];
  }> {
    const titleAssets = await this.assetDataService.findByType(
      AssetType.PLAYER_TITLE,
    );

    const titleByEnName = new Map<string, (typeof titleAssets)[0]>();
    for (const asset of titleAssets) {
      const en = asset.assetName?.en?.trim();
      if (en) titleByEnName.set(en.toLowerCase(), asset);
    }

    const gameDataRows = await this.gameDataService.findByAssetRefIds(
      titleAssets.map((a) => String(a._id)),
    );
    const gameDataByAssetRef = new Map(
      gameDataRows.map((g) => [String(g.assetRefId), g]),
    );

    const missingTitles: string[] = [];

    for (const family of ACHIEVEMENT_CATALOG_SEED) {
      for (const tier of family.tiers) {
        const asset = titleByEnName.get(tier.titleNameEn.toLowerCase());
        if (!asset) {
          missingTitles.push(tier.titleNameEn);
          continue;
        }
        if (!gameDataByAssetRef.get(String(asset._id))) {
          missingTitles.push(`${tier.titleNameEn} (missing GameData)`);
        }
      }
    }

    if (missingTitles.length) {
      throw new BadRequestException({
        message:
          'Cannot seed achievement catalog — missing PLAYER_TITLE assets or GameData',
        missingTitles,
      });
    }

    const docs: Array<Partial<Achievement> & { taskKey: AchievementTaskKey }> =
      [];

    for (const family of ACHIEVEMENT_CATALOG_SEED) {
      const mode = await this.gamemodeService.findByIdentity(
        family.gameModeIdentity,
        true,
        { _id: 1 },
      );

      const tiers = family.tiers.map((tier) => {
        const asset = titleByEnName.get(tier.titleNameEn.toLowerCase())!;
        const reward = gameDataByAssetRef.get(String(asset._id))!;

        return {
          tier: tier.tier,
          requiredAmount: tier.requiredAmount,
          requiredTask: tier.requiredTask,
          titleAssetId: asset.assetId,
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

    return { ok: true, count: docs.length, missingTitles: [] };
  }
}
