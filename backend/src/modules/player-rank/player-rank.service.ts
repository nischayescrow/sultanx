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
import { PlayerRankDocType } from './types/player-rank.type';
import {
  CreatePlayerRankDto,
  UpdatePlayerRankDto,
} from './dto/create-playerrank.dto';
import { PlayerRankStatus } from './schemas/player-rank.schema';

@Injectable()
export class PlayerRankService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly playerRankRepo: PlayerRankRepository,
    private readonly rewardService: RewardService,
  ) {}

  async findById(id: string) {
    try {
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

      const data: PlayerRankDocType[] = await Promise.all(
        findPlayerRank.data.map(async (doc) => {
          const findReward = await this.rewardService.search(
            String(doc.reward_id),
          );

          return {
            id: doc.id,
            rank: doc.rank,
            displayName: doc.displayName,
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

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findPlayerRank = await this.playerRankRepo.findAll(limit, page);

      const data: PlayerRankDocType[] = await Promise.all(
        findPlayerRank.data.map(async (doc) => {
          const findReward = await this.rewardService.search(
            String(doc.reward_id),
          );

          return {
            id: doc.id,
            rank: doc.rank,
            displayName: doc.displayName,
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

      await this.playerRankRepo.create(createPlayerRankDto);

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
      await this.findById(id);

      if (updatePlayerRankDto.rank) {
        const findRank = await this.playerRankRepo.findByRankNo(
          updatePlayerRankDto.rank,
        );

        if (findRank && findRank.id !== id) {
          throw new BadRequestException('Player rank already exist!');
        }
      }

      if (updatePlayerRankDto.reward_id) {
        const findReward = await this.rewardService.findById(
          String(updatePlayerRankDto.reward_id),
        );
      }

      await this.playerRankRepo.update(id, updatePlayerRankDto);

      //Remove data from redis
      await this.redis.del(`playerLevelData:${id}`);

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

      return {
        message: 'Player Rank deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
