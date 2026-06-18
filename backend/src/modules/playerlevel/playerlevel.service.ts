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
import {
  PlayerLevelDocType,
  PlayerLevelFullDocType,
  PlayerLevelPayloadType,
} from './types/playerLevel.type';
import { RewardService } from '../reward/reward.service';
import { ItemService } from '../item/item.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { Types } from 'mongoose';

@Injectable()
export class PlayerlevelService {
  constructor(
    private readonly playerLevelRepo: PlayerLevelRepository,
    private readonly rewardService: RewardService,
    private readonly itemService: ItemService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string) {
    try {
      const findPlayerLevel = await this.playerLevelRepo.findById(id);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player level do not found!');
      }

      const data: PlayerLevelFullDocType = {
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
            displayName: doc.displayName.en,
            xpToLevel: doc.xpToLevel,
            reward_id: String(doc.reward_id),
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
            displayName: doc.displayName.en,
            xpToLevel: doc.xpToLevel,
            reward_id: String(doc.reward_id),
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

      await this.playerLevelRepo.create({
        ...createPlayerlevelDto,
        reward_id: new Types.ObjectId(createPlayerlevelDto.reward_id),
        displayName: {
          en: createPlayerlevelDto.displayName,
          ar: await this.localService.translateText(
            createPlayerlevelDto.displayName,
            Language.ARABIC,
          ),
        },
      });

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
      const { displayName, ...rest } = updatePlayerlevelDto;
      const payload: Partial<PlayerLevelPayloadType> = { ...rest };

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

      if (updatePlayerlevelDto.displayName) {
        payload.displayName = {
          en: updatePlayerlevelDto.displayName,
          ar: await this.localService.translateText(
            updatePlayerlevelDto.displayName,
            Language.ARABIC,
          ),
        };
      }

      await this.playerLevelRepo.update(id, payload);

      //Remove data from redis
      await this.redisService.del(`playerLevelData:${id}`);
      await this.redisService.del(
        `playerLevelData:level:${findLevel.data.level}`,
      );
      await this.redisService.delPattern(`playerLevelData:all:lang:*`);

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
      const findLevel = await this.findById(id);

      await this.playerLevelRepo.delete(id);

      //Remove data from redis
      await this.redisService.del(`playerLevelData:${id}`);
      await this.redisService.del(
        `playerLevelData:level:${findLevel.data.level}`,
      );
      await this.redisService.delPattern(`playerLevelData:all:lang:*`);

      return {
        message: 'Player level deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
