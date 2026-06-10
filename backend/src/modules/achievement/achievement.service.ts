import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';
import { GamemodeService } from '../gamemode/gamemode.service';
import { AchmDocType, AchmFullDocType } from './types/achievement.type';
import { RewardService } from '../reward/reward.service';
import { AchievementDocument } from './schemas/achievement.schema';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { CreateAchmDocDto, UpdateAchmDocDto } from './dto/achievementDoc.dto';
import { LocalizedTextType } from '../localization/types/localized.type';

@Injectable()
export class AchievementService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly achievementRepo: AchievementRepository,
    private readonly gameModeService: GamemodeService,
    private readonly rewardService: RewardService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Achievement document id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(`achievement:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument = JSON.parse(getDataFromRedis);

        return {
          data: {
            id: data._id ?? data.id,
            name: data.name,
            game_mode: data.game_mode,
            requiredTask: data.requiredTask,
            requiredAmount: data.requiredAmount,
            reward_id: data.reward_id,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          },
        };
      }

      const findDoc = await this.achievementRepo.findById(id);

      //Store data in redis for 4 hr
      await this.redisService.set(`achievement:${id}`, findDoc);

      const data: AchmDocType = {
        id: findDoc.id,
        name: await this.localService.translate(findDoc.name, Language.ENGLISH),
        game_mode: findDoc.game_mode,
        requiredTask: await this.localService.translate(
          findDoc.requiredTask,
          Language.ENGLISH,
        ),
        requiredAmount: findDoc.requiredAmount,
        reward_id: findDoc.reward_id,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByIdFullDoc(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Achievement document id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(`achievement:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument = JSON.parse(getDataFromRedis);

        return {
          data: {
            id: data._id ?? data.id,
            name: data.name,
            game_mode: data.game_mode,
            requiredTask: data.requiredTask,
            requiredAmount: data.requiredAmount,
            reward_id: data.reward_id,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          },
        };
      }

      const findDoc = await this.achievementRepo.findById(id);

      //Store data in redis for 4 hr
      await this.redisService.set(`achievement:${id}`, findDoc);

      const data: AchmFullDocType = {
        id: findDoc.id,
        name: findDoc.name,
        game_mode: findDoc.game_mode,
        requiredTask: findDoc.requiredTask,
        requiredAmount: findDoc.requiredAmount,
        reward_id: findDoc.reward_id,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByGameMode(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `achievement:gamemode:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.achievementRepo.findByGameMode(id);

      //Store data in redis for 4 hr
      await this.redisService.set(`achievement:gamemode:${id}`, findDoc);

      return { data: findDoc };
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
          const findReward = doc.reward_id
            ? await this.rewardService.search(String(doc.reward_id))
            : null;

          let data: AchmDocType = {
            id: doc.id,
            name: await this.localService.translate(doc.name, Language.ENGLISH),
            reward_name: (findReward?.data[0].item_name ??
              findReward?.data[0].currency_name ??
              '') as string,
            quantity: findReward?.data[0].quantity ?? 0,
            requiredTask: await this.localService.translate(
              doc.requiredTask,
              Language.ENGLISH,
            ),
            requiredAmount: doc.requiredAmount,
            reward_id: doc.reward_id,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };

          if (doc.game_mode) {
            const findGameMode = await this.gameModeService.findById(
              String(doc.game_mode),
            );

            data.game_mode = await this.localService.translate(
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
          const findReward = doc.reward_id
            ? await this.rewardService.search(String(doc.reward_id))
            : null;

          let data: AchmDocType = {
            id: doc.id,
            name: await this.localService.translate(doc.name, Language.ENGLISH),
            reward_name: (findReward?.data[0].item_name ??
              findReward?.data[0].currency_name ??
              '') as string,
            quantity: findReward?.data[0].quantity ?? 0,
            requiredTask: await this.localService.translate(
              doc.requiredTask,
              Language.ENGLISH,
            ),
            requiredAmount: doc.requiredAmount,
            reward_id: doc.reward_id,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };

          if (doc.game_mode) {
            const findGameMode = await this.gameModeService.findById(
              String(doc.game_mode),
            );

            data.game_mode = await this.localService.translate(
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
        String(createAchievementDto.reward_id),
      );

      const payload: CreateAchmDocDto = {
        name: {
          en: createAchievementDto.name,
          ar: await this.localService.translateText(
            createAchievementDto.name,
            Language.ARABIC,
          ),
        },
        game_mode: createAchievementDto.game_mode,
        requiredTask: {
          en: createAchievementDto.requiredTask,
          ar: await this.localService.translateText(
            createAchievementDto.requiredTask,
            Language.ARABIC,
          ),
        },
        requiredAmount: createAchievementDto.requiredAmount,
        reward_id: createAchievementDto.reward_id,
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

      if (updateAchievementDto.game_mode) {
        payload.game_mode = updateAchievementDto.game_mode;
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

      if (updateAchievementDto.reward_id) {
        const findReward = await this.rewardService.findById(
          String(updateAchievementDto.reward_id),
        );
      }

      const updated = await this.achievementRepo.update(id, payload);

      //remove old data from redis
      await this.redis.del(`achievement:${id}`);
      await this.redis.del(`achievement:all`);
      await this.redis.del(`achievement:gamemode:${id}`);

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
      await this.redis.del(`achievement:${id}`);
      await this.redis.del(`achievement:all`);
      await this.redis.del(`achievement:gamemode:${id}`);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
