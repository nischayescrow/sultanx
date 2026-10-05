import { Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { RedisService } from '../redis/redis.service';
import { User } from '../user/schemas/user.schema';
import {
  CreateGameOpenDto,
  UpdateGameOpenDto,
} from './dto/create-game-open.dto';
import { GameOpenLogRepository } from './repositories/game-open.repository';
import { GameOpenLog, toUtcOpenDay } from './schemas/game-open.schema';
import {
  GameOpenLogDoc,
  GameOpenLogFindAllResType,
  GameOpenLogFindByUserIdResType,
  GameOpenLogFullDoc,
  GameOpenLogPayload,
} from './types/game-open.type';

@Injectable()
export class GameOpenService {
  constructor(
    private readonly gameOpenLogRepo: GameOpenLogRepository,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: GameOpenLogFullDoc }> {
    const logId = id.trim();
    let log: MongoEntity<GameOpenLog> | null = null;
    const cached = await this.redisService.get(`gameOpenData:${logId}`);

    if (cached) {
      log = JSON.parse(cached) as MongoEntity<GameOpenLog>;
    }

    if (!log) {
      log = await this.gameOpenLogRepo.findById(logId);
      await this.redisService.set(`gameOpenData:${logId}`, log);
    }

    return { data: this.toDocument(log) };
  }

  async findByUserId(userId: string): Promise<GameOpenLogFindByUserIdResType> {
    const normalizedUserId = userId.trim();
    const logs = await this.gameOpenLogRepo.findByUserId(normalizedUserId);

    return {
      data: logs.map((log) => this.toDocument(log)),
    };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<GameOpenLogFindAllResType> {
    const logs = await this.gameOpenLogRepo.findAll(limit, page, all);

    return {
      data: logs.data.map((log) => this.toDocument(log)),
      total: logs.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<GameOpenLogFindAllResType> {
    const logs = await this.gameOpenLogRepo.search(text.trim(), limit, page);

    return {
      data: logs.data.map((log) => this.toDocument(log)),
      total: logs.total,
      page,
      limit,
    };
  }

  async create(dto: CreateGameOpenDto) {
    await this.assertUserExists(dto.userId);

    const payload: GameOpenLogPayload = {
      userId: new Types.ObjectId(dto.userId.trim()),
      openDay: toUtcOpenDay(dto.lastOpenedAt),
      lastOpenedAt: dto.lastOpenedAt,
    };

    await this.gameOpenLogRepo.create(payload);

    return { message: 'Game open log created successfully' };
  }

  async updateById(id: string, dto: UpdateGameOpenDto) {
    const logId = id.trim();
    await this.gameOpenLogRepo.findById(logId);
    const payload: Partial<GameOpenLogPayload> = {};

    if (dto.userId !== undefined) {
      await this.assertUserExists(dto.userId);
      payload.userId = new Types.ObjectId(dto.userId.trim());
    }

    if (dto.lastOpenedAt !== undefined) {
      payload.lastOpenedAt = dto.lastOpenedAt;
      payload.openDay = toUtcOpenDay(dto.lastOpenedAt);
    }

    await this.gameOpenLogRepo.update(logId, payload);
    await this.invalidateCaches(logId);

    return { message: 'Game open log updated successfully' };
  }

  async deleteById(id: string) {
    const logId = id.trim();
    await this.gameOpenLogRepo.findById(logId);
    await this.gameOpenLogRepo.deleteById(logId);
    await this.invalidateCaches(logId);

    return { message: 'Game open log deleted successfully' };
  }

  async deleteByUserId(userId: string) {
    const normalizedUserId = userId.trim();
    await this.assertUserExists(normalizedUserId);

    const logs = await this.gameOpenLogRepo.findByUserId(normalizedUserId);
    await this.gameOpenLogRepo.deleteByUserId(normalizedUserId);
    await Promise.all(
      logs.map((log) => this.invalidateCaches(String(log._id))),
    );

    return { message: 'Game open logs deleted successfully' };
  }

  private toDocument(log: MongoEntity<GameOpenLog>): GameOpenLogDoc {
    return {
      id: String(log._id),
      userId: String(log.userId),
      openDay: log.openDay,
      lastOpenedAt: log.lastOpenedAt,
      createdAt: log.createdAt,
      updatedAt: log.updatedAt,
    };
  }

  private async assertUserExists(userId: string): Promise<void> {
    const exists = await this.userModel.exists({ _id: userId.trim() });

    if (!exists) {
      throwNotFoundException('User not found!', userId);
    }
  }

  private async invalidateCaches(id: string): Promise<void> {
    await this.redisService.del(`gameOpenData:${id}`);
  }
}
