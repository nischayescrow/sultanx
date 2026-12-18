import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PlayerLevelRepository } from './repository/playerlevel.repository';
import {
  AllLevelDocType,
  AllPlayerLevelDoc,
  PlayerLevelDocType,
} from './types/playerLevel.type';
import { RemoteConfigService } from '../config/config.service';
import {
  cumulativeLxp,
  LEVEL_CAP,
  levelForXp,
  levelTargetFor,
} from './level-curve';
import { LEVEL_CATEGORY_ASSET_TYPE } from './level-category-asset';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import {
  LocalizationService,
  localizeFields,
} from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameDataService } from '../gameData/gameData.service';
import { AssetDataService } from '../assetData/assetData.service';
import { deliverableCodes } from '../reward-grant/reward-item.rules';
import { PlayerLevel } from './schemas/playerLevel.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class PlayerlevelService {
  constructor(
    private readonly playerLevelRepo: PlayerLevelRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameDataService: GameDataService,
    private readonly gameSettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    private readonly config: RemoteConfigService,
    private readonly assetData: AssetDataService,
  ) {}

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `playerLevelData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<PlayerLevel> = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findPlayerLevel = await this.playerLevelRepo.findById(
        id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`playerLevelData:${id}`, findPlayerLevel);
      }

      return findPlayerLevel;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  //Give player level info. from mongodb
  async findByLevelNo(
    level: number,
    lang: Language,
    projection?: MongoProjection,
  ): Promise<Partial<PlayerLevelDocType>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `playerLevelData:level:${level}:lang:${lang}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: Partial<PlayerLevelDocType> =
            JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findPlayerLevel = await this.playerLevelRepo.findByLevelNo(
        level,
        projection,
      );

      const data: Partial<PlayerLevelDocType> = localizeFields(
        findPlayerLevel,
        ['displayName'],
        lang,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `playerLevelData:level:${level}:lang:${lang}`,
          data,
        );
      }

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Queries records by By Level Nos. */
  async findByLevelNos(levels: number[]): Promise<MongoEntity<PlayerLevel>[]> {
    try {
      if (!levels.length) return [];
      return this.playerLevelRepo.findByLevelNos(levels);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * The 50-level table (GDD Level Rewards; M08): LXP curve 100 × N, the
   * reward of each level from `level_rewards`, and the level-up RC from
   * `economy`. Read from config on every call (no Redis copy), so an ADM-49
   * edit shows at the next fetch. BF71: an item id the catalog can't give yet
   * is a placeholder too ("Coming soon", Level Rewards #14).
   */
  async findAllFromRedis(): Promise<{ data: AllLevelDocType[] }> {
    const [rewards, economy] = await Promise.all([
      this.config.get('level_rewards'),
      this.config.get('economy'),
    ]);
    const codes = rewards.levels
      .filter((row) => !row.placeholder)
      .map((row) => row.item_id);
    const ready = deliverableCodes(
      codes,
      await this.assetData.findActiveByItemCodes(codes),
    );
    const data = rewards.levels.map((row) => ({
      level: row.level,
      levelName: `Level ${row.level}`,
      requiredXp: cumulativeLxp(row.level),
      lxp_from_previous:
        row.level > 1
          ? cumulativeLxp(row.level) - cumulativeLxp(row.level - 1)
          : 0,
      reward_type: LEVEL_CATEGORY_ASSET_TYPE[row.category],
      reward_name: row.item_id,
      quantity: 1,
      item_id: row.item_id,
      placeholder: row.placeholder || !ready.has(row.item_id),
      category: row.category,
      rarity: row.rarity,
      set: row.set,
      star: row.star,
      anchor: row.anchor,
      milestone: row.milestone,
      level_up_rc: row.level > 1 ? economy.level_up_rc : 0,
      is_max_level: row.level >= LEVEL_CAP,
    }));
    return { data };
  }

  /** One row of the level table (L1–L50; levels out of range are clamped). */
  async getPlayerLevelInfo(level: number): Promise<AllPlayerLevelDoc> {
    const l = Math.min(Math.max(Math.floor(level || 1), 1), LEVEL_CAP);
    const { data } = await this.findAllFromRedis();
    return data[l - 1];
  }

  /** The level a lifetime LXP total reaches on the 100 × N curve (1–50). */
  findPlayerLevelFromXp(xp: number): { level: number; levelTarget: number } {
    const level = levelForXp(xp);
    return { level, levelTarget: levelTargetFor(level) };
  }
}
