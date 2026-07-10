import { Injectable } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';
import { GamemodeService } from '../gamemode/gamemode.service';
import { AchmDocType } from './types/achievement.type';
import { RewardService } from '../reward/reward.service';
import { Achievement } from './schemas/achievement.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { CreateAchmDocDto, UpdateAchmDocDto } from './dto/achievementDoc.dto';
import { LocalizedTextType } from '../localization/types/localized.type';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { translate } from '@/utils/helperFunctions';

@Injectable()
export class AchievementService {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    private readonly gameModeService: GamemodeService,
    private readonly rewardService: RewardService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(
    id: string,
    withAllLang: boolean = false,
    projection?: MongoProjection,
  ) {
    try {
      let findDoc: MongoEntity<Achievement> | null = null;

      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `achievement:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<Achievement> = JSON.parse(getDataFromRedis);

          findDoc = data;
        }
      }

      if (!findDoc) {
        findDoc = await this.achievementRepo.findById(id);
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`achievement:${id}`, findDoc);
      }

      if (withAllLang) {
        return {
          data: findDoc,
        };
      }

      const data: AchmDocType = {
        id: String(findDoc._id),
        name: translate(findDoc.name, Language.ENGLISH),
        gameMode: String(findDoc.gameMode),
        requiredTask: translate(findDoc.requiredTask, Language.ENGLISH),
        requiredAmount: findDoc.requiredAmount,
        rewardId: findDoc.rewardId,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findPlayerAchm = await this.achievementRepo.search(
        text,
        limit,
        page,
      );

      const data: AchmDocType[] = await Promise.all(
        findPlayerAchm.data.map(async (doc) => {
          const findReward = doc.rewardId
            ? await this.rewardService.search(String(doc.rewardId))
            : null;

          let data: AchmDocType = {
            id: String(doc._id),
            name: translate(doc.name, Language.ENGLISH),
            rewardName: (findReward?.data[0].item_name ??
              findReward?.data[0].currency_name ??
              '') as string,
            quantity: findReward?.data[0].quantity ?? 0,
            requiredTask: translate(doc.requiredTask, Language.ENGLISH),
            requiredAmount: doc.requiredAmount,
            rewardId: doc.rewardId,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };

          if (doc.gameMode) {
            const findGameMode = await this.gameModeService.findById(
              String(doc.gameMode),
            );

            data.gameMode = translate(
              findGameMode.data.name as LocalizedTextType,
              Language.ENGLISH,
            );
          }

          return data;
        }),
      );

      return {
        data,
        total: findPlayerAchm.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findPlayerAchm = await this.achievementRepo.findAll(limit, page);

      const data: AchmDocType[] = await Promise.all(
        findPlayerAchm.data.map(async (doc) => {
          const findReward = doc.rewardId
            ? await this.rewardService.search(String(doc.rewardId))
            : null;

          let data: AchmDocType = {
            id: String(doc._id),
            name: translate(doc.name, Language.ENGLISH),
            rewardName: (findReward?.data[0].item_name ??
              findReward?.data[0].currency_name ??
              '') as string,
            quantity: findReward?.data[0].quantity ?? 0,
            requiredTask: translate(doc.requiredTask, Language.ENGLISH),
            requiredAmount: doc.requiredAmount,
            rewardId: doc.rewardId,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };

          if (doc.gameMode) {
            const findGameMode = await this.gameModeService.findById(
              String(doc.gameMode),
            );

            data.gameMode = translate(
              findGameMode.data.name as LocalizedTextType,
              Language.ENGLISH,
            );
          }

          return data;
        }),
      );

      return {
        data,
        total: findPlayerAchm.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createAchievementDto: CreateAchievementDto) {
    try {
      const findReward = await this.rewardService.findById(
        String(createAchievementDto.rewardId),
      );

      const payload: CreateAchmDocDto = {
        name: {
          en: createAchievementDto.name,
          ar: await this.localService.translateText(
            createAchievementDto.name,
            Language.ARABIC,
          ),
        },
        gameMode: createAchievementDto.gameMode,
        requiredTask: {
          en: createAchievementDto.requiredTask,
          ar: await this.localService.translateText(
            createAchievementDto.requiredTask,
            Language.ARABIC,
          ),
        },
        requiredAmount: createAchievementDto.requiredAmount,
        rewardId: createAchievementDto.rewardId,
      };

      const created = await this.achievementRepo.create(payload);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateAchievementDto: UpdateAchievementDto) {
    try {
      await this.findById(id);

      const payload: UpdateAchmDocDto = {};

      if (updateAchievementDto.name) {
        payload.name = {
          en: updateAchievementDto.name,
          ar: await this.localService.translateText(
            updateAchievementDto.name,
            Language.ARABIC,
          ),
        };
      }

      if (updateAchievementDto.gameMode) {
        payload.gameMode = updateAchievementDto.gameMode;
      }

      if (updateAchievementDto.requiredTask) {
        payload.requiredTask = {
          en: updateAchievementDto.requiredTask,
          ar: await this.localService.translateText(
            updateAchievementDto.requiredTask,
            Language.ARABIC,
          ),
        };
      }

      if (updateAchievementDto.requiredAmount) {
        payload.requiredAmount = updateAchievementDto.requiredAmount;
      }

      if (updateAchievementDto.rewardId) {
        await this.rewardService.findById(
          String(updateAchievementDto.rewardId),
        );
      }

      const updated = await this.achievementRepo.update(id, payload);

      //remove old data from redis
      await this.redisService.delPattern(`achievement:*`);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      const deleted = await this.achievementRepo.delete(id);

      //remove old data from redis
      await this.redisService.delPattern(`achievement:*`);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
