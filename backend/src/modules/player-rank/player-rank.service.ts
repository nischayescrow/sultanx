import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RewardService } from '../reward/reward.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { PlayerRankRepository } from './repository/player-rank.repository';
import {
  PlayerRankDocType,
  PlayerRankPayloadType,
  PlayerRankResDocType,
} from './types/player-rank.type';
import {
  CreatePlayerRankDto,
  UpdatePlayerRankDto,
} from './dto/create-playerrank.dto';
import { PlayerRankStatus } from './schemas/player-rank.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { Types } from 'mongoose';

@Injectable()
export class PlayerRankService {
  constructor(
    private readonly playerRankRepo: PlayerRankRepository,
    private readonly rewardService: RewardService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `playerRankData:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: PlayerRankDocType = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findPlayerLevel = await this.playerRankRepo.findById(id);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player rank do not found!');
      }

      const data: PlayerRankDocType = {
        id: findPlayerLevel.id,
        rank: findPlayerLevel.rank,
        displayName: findPlayerLevel.displayName,
        xpToRank: findPlayerLevel.xpToRank,
        reward_id: findPlayerLevel.reward_id,
        status: findPlayerLevel.status,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`playerRankData:${id}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findPlayerRank = await this.playerRankRepo.search(
        text,
        limit,
        page,
      );

      const data: PlayerRankResDocType[] = await Promise.all(
        findPlayerRank.data.map(async (doc) => {
          const findReward = await this.rewardService.findById(
            String(doc.reward_id),
          );

          return {
            id: doc.id,
            rank: doc.rank,
            displayName: doc.displayName.en,
            xpToRank: doc.xpToRank,
            reward_id: doc.reward_id,
            reward_name: (String(findReward.data.item_id) ??
              findReward.data.currency_name) as string,
            quantity: findReward.data[0].quantity,
            status: doc.status,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };
        }),
      );

      return {
        data,
        total: findPlayerRank.total,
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
      const findPlayerRank = await this.playerRankRepo.findAll(limit, page);

      const data: PlayerRankResDocType[] = await Promise.all(
        findPlayerRank.data.map(async (doc) => {
          const findReward = await this.rewardService.search(
            String(doc.reward_id),
          );

          return {
            id: doc.id,
            rank: doc.rank,
            displayName: doc.displayName.en,
            xpToRank: doc.xpToRank,
            reward_id: doc.reward_id,
            reward_name: (findReward.data[0].item_name ??
              findReward.data[0].currency_name) as string,
            quantity: findReward.data[0].quantity,
            status: doc.status,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };
        }),
      );

      return {
        data,
        total: findPlayerRank.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createPlayerRankDto: CreatePlayerRankDto) {
    try {
      const findPlayerRank = await this.playerRankRepo.findByRankNo(
        createPlayerRankDto.rank,
      );

      // console.log('findPlayerRank: ', findPlayerRank);

      if (findPlayerRank) {
        throw new BadRequestException('Player rank already exist!');
      }

      const findReward = await this.rewardService.findById(
        String(createPlayerRankDto.reward_id),
      );

      createPlayerRankDto.status = PlayerRankStatus.ACTIVE;

      await this.playerRankRepo.create({
        ...createPlayerRankDto,
        reward_id: new Types.ObjectId(createPlayerRankDto.reward_id),
        displayName: {
          en: await this.localService.translateText(
            createPlayerRankDto.displayName,
            Language.ENGLISH,
          ),
          ar: await this.localService.translateText(
            createPlayerRankDto.displayName,
            Language.ARABIC,
          ),
        },
      });

      return {
        message: 'Player rank created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updatePlayerRankDto: UpdatePlayerRankDto) {
    try {
      const findRank = await this.findById(id);

      const payload: Partial<PlayerRankPayloadType> = {};

      if (
        updatePlayerRankDto.displayName &&
        findRank.data.displayName.en !== updatePlayerRankDto.displayName
      ) {
        payload.displayName = {
          en: await this.localService.translateText(
            updatePlayerRankDto.displayName,
            Language.ENGLISH,
          ),
          ar: await this.localService.translateText(
            updatePlayerRankDto.displayName,
            Language.ARABIC,
          ),
        };
      }

      if (updatePlayerRankDto.rank) {
        const findRank = await this.playerRankRepo.findByRankNo(
          updatePlayerRankDto.rank,
        );

        if (findRank && findRank.id !== id) {
          throw new BadRequestException('Player rank already exist!');
        }

        payload.rank = updatePlayerRankDto.rank;
      }

      if (updatePlayerRankDto.reward_id) {
        const findReward = await this.rewardService.findById(
          String(updatePlayerRankDto.reward_id),
        );

        payload.reward_id = updatePlayerRankDto.reward_id;
      }

      if (updatePlayerRankDto.xpToRank) {
        payload.xpToRank = updatePlayerRankDto.xpToRank;
      }

      if (updatePlayerRankDto.status !== undefined) {
        payload.status = updatePlayerRankDto.status;
      }

      await this.playerRankRepo.update(id, payload);

      //Remove data from redis
      await this.redisService.del(`playerRankData:${id}`);

      return {
        message: 'Player Rank updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      //   console.log('deleteById: ', id);
      await this.findById(id);

      // await this.updateById(id, { status: PlayerRankStatus.DELETED });

      await this.playerRankRepo.delete(id);

      //remove data from redis
      await this.redisService.del(`playerRankData:${id}`);

      return {
        message: 'Player Rank deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
