import { Injectable, NotFoundException } from '@nestjs/common';
import { GameOpenLogRepository } from './repositories/game-open.repository';
import { UpdateGameOpenLogDto } from './dto/create-game-open.dto';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameOpenLog, toUtcOpenDay } from './schemas/game-open.schema';

@Injectable()
export class GameOpenService {
  constructor(
    private readonly gameOpenLogRepo: GameOpenLogRepository,
    private readonly redisService: RedisService,
  ) {}

  /** Loads one game-open log by id with Redis cache. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameOpenLog> }> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `gameOpenData:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<GameOpenLog> = JSON.parse(getDataFromRedis);
          return { data };
        }
      }

      const findLog = await this.gameOpenLogRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`gameOpenData:${id}`, findLog);
      }

      return { data: findLog };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Lists open logs for a user, optionally bounded by UTC date range. */
  async findByUserId(
    user_id: string,
    min?: Date,
    max?: Date,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameOpenLog>[] }> {
    try {
      const findLogs = await this.gameOpenLogRepo.findByUserId(
        user_id,
        min,
        max,
        projection,
      );

      return { data: findLogs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Records daily app open for the authenticated user.
   * `lastOpenedAt` / `openDay` are taken from server receive time (UTC).
   */
  async create(userId: string) {
    try {
      const lastOpenedAt = new Date();
      const openDay = toUtcOpenDay(lastOpenedAt);

      await this.gameOpenLogRepo.upsertDailyOpen({
        userId,
        openDay,
        lastOpenedAt,
      });

      return {
        message: 'Game log created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Patches a log entry and clears its Redis cache. */
  async updateById(id: string, updateGameOpenLogDto: UpdateGameOpenLogDto) {
    try {
      const updated = await this.gameOpenLogRepo.update(
        id,
        updateGameOpenLogDto,
      );

      if (!updated) {
        throw new NotFoundException('Game open log do not found!');
      }

      await this.redisService.del(`gameOpenData:${id}`);

      return {
        status: true,
        message: 'Game open log updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Deletes a log document and drops cached copy. */
  async deleteById(id: string) {
    try {
      await this.gameOpenLogRepo.delete(id);
      await this.redisService.del(`gameOpenData:${id}`);

      return {
        message: 'Game Log deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes all open logs for account cleanup. */
  async deleteByUserId(user_id: string) {
    try {
      await this.gameOpenLogRepo.deleteByUserId(user_id);
      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
