import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreatePlayerInventoryDto } from './dto/create-player-inventory.dto';
import { UpdatePlayerInventoryDto } from './dto/update-player-inventory.dto';
import Redis from 'ioredis';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { isObjectIdOrHexString } from 'mongoose';
import { PlayerInventoryDocument } from './schema/player-inventory.schema';

@Injectable()
export class PlayerInventoryService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly playerInvetoryRepo: PlayerInventoryRepository,
  ) {}

  async findById(id: string) {
    try {
      if (!isObjectIdOrHexString(id)) {
        throw new BadRequestException('Invalid Match Id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `playerInventoryData:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findInvetory = await this.playerInvetoryRepo.findById(id);

      // console.log('findById', findInvetory);

      if (!findInvetory) {
        throw new NotFoundException('Playor inventory do not found!');
      }

      const data: Partial<PlayerInventoryDocument> & { id: string } = {
        id: findInvetory.id,
        user_id: findInvetory.user_id,
        equipped_avatar: findInvetory.equipped_avatar,
        owned_avatars: findInvetory.owned_avatars,
        equipped_car_id: findInvetory.equipped_car_id,
        owned_car_ids: findInvetory.owned_car_ids,
        badges: findInvetory.badges,
        achievements: findInvetory.achievements,
        totalCarOwned: findInvetory.totalCarOwned,
        favourite_car_id: findInvetory.favourite_car_id,
      };

      // Store data in redis for 4 hr
      await this.redis.set(
        `playerInventoryData:${id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `playerInventoryData:user:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findInvetory = await this.playerInvetoryRepo.findByUserId(id);

      // console.log('findById', findInvetory);

      if (!findInvetory) {
        throw new NotFoundException('Match do not found!');
      }

      const data: Partial<PlayerInventoryDocument> & { id: string } = {
        id: findInvetory.id,
        user_id: findInvetory.user_id,
        equipped_avatar: findInvetory.equipped_avatar,
        owned_avatars: findInvetory.owned_avatars,
        equipped_car_id: findInvetory.equipped_car_id,
        owned_car_ids: findInvetory.owned_car_ids,
        badges: findInvetory.badges,
        achievements: findInvetory.achievements,
        totalCarOwned: findInvetory.totalCarOwned,
        favourite_car_id: findInvetory.favourite_car_id,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `playerInventoryData:user:${id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(
    user_id: string,
    createPlayerInventoryDto: CreatePlayerInventoryDto,
  ) {
    // console.log('CreatePlayerInventoryDto: ', CreatePlayerInventoryDto);

    try {
      const findInvetory = await this.playerInvetoryRepo.findByUserId(user_id);

      if (findInvetory) {
        throw new BadRequestException('Player already have inventory!');
      }

      const createdMatch = await this.playerInvetoryRepo.create(
        createPlayerInventoryDto,
      );

      return {
        message: 'Player inventory created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updatePlayerInventoryDto: UpdatePlayerInventoryDto,
  ) {
    // console.log('updatePlayerInventoryDto: ', updatePlayerInventoryDto);
    try {
      const findInvetory = await this.findById(id);

      if (updatePlayerInventoryDto.user_id) {
        const findInvetory = await this.playerInvetoryRepo.findByUserId(
          updatePlayerInventoryDto.user_id,
        );

        if (findInvetory) {
          throw new BadRequestException('Player inventory already exist!');
        }
      }

      await this.playerInvetoryRepo.update(id, updatePlayerInventoryDto);

      //remove data in redis
      await this.redis.del(`playerInventoryData:${findInvetory.data.id}`);

      //remove data in redis
      await this.redis.del(
        `playerInventoryData:user:${findInvetory.data.user_id}`,
      );

      return {
        status: true,
        message: 'Player inventory updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findInvetory = await this.findById(id);

      // console.log('UpdateId: ', id);

      await this.playerInvetoryRepo.delete(id);

      //remove data in redis
      await this.redis.del(`playerInventoryData:${findInvetory.data.id}`);

      //remove data in redis
      await this.redis.del(
        `playerInventoryData:user:${findInvetory.data.user_id}`,
      );

      return {
        message: 'Player inventory deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
