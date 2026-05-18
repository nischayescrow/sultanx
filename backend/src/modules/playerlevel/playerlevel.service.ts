import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CreatePlayerlevelDto,
  UpdatePlayerlevelDto,
} from './dto/create-playerlevel.dto';
import { PlayerLevelStatus } from './schemas/playerLevel.schema';
import { PlayerLevelRepository } from './repository/playerlevel.repository';
import { Types } from 'mongoose';
import { PlayerLevelDocType } from './types/playerLevel.type';
import { RewardService } from '../reward/reward.service';
import { RewardItemService } from '../reward-item/reward-item.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';

@Injectable()
export class PlayerlevelService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly playerLevelRepo: PlayerLevelRepository,
    private readonly rewardService: RewardService,
    private readonly rewardItemService: RewardItemService,
  ) {}

  async findById(id: string) {
    try {
      const findPlayerLevel = await this.playerLevelRepo.findById(id);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player level do not found!');
      }

      const data: PlayerLevelDocType = {
        id: findPlayerLevel.id,
        level: findPlayerLevel.level,
        displayName: findPlayerLevel.displayName,
        xpToLevel: findPlayerLevel.xpToLevel,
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
      const findPlayerLevel = await this.playerLevelRepo.search(
        text,
        limit,
        page,
      );

      const data: PlayerLevelDocType[] = await Promise.all(
        findPlayerLevel.data.map(async (doc) => {
          const findReward = await this.rewardService.search(
            String(doc.reward_id),
          );

          return {
            id: doc.id,
            level: doc.level,
            displayName: doc.displayName,
            xpToLevel: doc.xpToLevel,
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
        total: findPlayerLevel.total,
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
      const findPlayerLevel = await this.playerLevelRepo.findAll(limit, page);

      const data: PlayerLevelDocType[] = await Promise.all(
        findPlayerLevel.data.map(async (doc) => {
          const findReward = await this.rewardService.search(
            String(doc.reward_id),
          );

          return {
            id: doc.id,
            level: doc.level,
            displayName: doc.displayName,
            xpToLevel: doc.xpToLevel,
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
        total: findPlayerLevel.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createPlayerlevelDto: CreatePlayerlevelDto) {
    try {
      const findPlayerLevel = await this.playerLevelRepo.findByLevelNo(
        createPlayerlevelDto.level,
      );

      // console.log('findPlayerLevel: ', findPlayerLevel);

      if (findPlayerLevel) {
        throw new BadRequestException('Player level already exist!');
      }

      const findReward = await this.rewardService.findById(
        String(createPlayerlevelDto.reward_id),
      );

      createPlayerlevelDto.status = PlayerLevelStatus.ACTIVE;

      await this.playerLevelRepo.create(createPlayerlevelDto);

      return {
        message: 'Player level created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updatePlayerlevelDto: UpdatePlayerlevelDto) {
    try {
      const findLevel = await this.findById(id);

      if (updatePlayerlevelDto.level) {
        const findLevel = await this.playerLevelRepo.findByLevelNo(
          updatePlayerlevelDto.level,
        );

        if (findLevel && findLevel.id !== id) {
          throw new BadRequestException('Player level already exist!');
        }
      }

      if (updatePlayerlevelDto.reward_id) {
        const findReward = await this.rewardService.findById(
          String(updatePlayerlevelDto.reward_id),
        );
      }

      await this.playerLevelRepo.update(id, updatePlayerlevelDto);

      //Remove data from redis
      await this.redis.del(`playerLevelData:${id}`);
      await this.redis.del(`playerLevelData:level:${findLevel.data.level}`);

      return {
        message: 'Player level updated successfully',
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

      await this.updateById(id, { status: PlayerLevelStatus.DELETED });

      return {
        message: 'Player level deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
