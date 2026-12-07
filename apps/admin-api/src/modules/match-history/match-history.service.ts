import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { GamemodeService } from '../gamemode/gamemode.service';
import { RedisService } from '../redis/redis.service';
import {
  CreateMatchHistoryDto,
  UpdateMatchHistoryDto,
} from './dto/create-match-history.dto';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import {
  MatchHistory,
  MatchHistoryDocument,
} from './schemas/match-history.schema';
import {
  MatchHistoryDoc,
  MatchHistoryFindAllResType,
  MatchHistoryFullDoc,
  MatchHistoryPayload,
} from './types/match-history.types';

@Injectable()
export class MatchHistoryService {
  constructor(
    private readonly matchHistoryRepo: MatchHistoryRepository,
    @Inject(forwardRef(() => GamemodeService))
    private readonly gameModeService: GamemodeService,
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MatchHistoryFullDoc }> {
    const matchId = id.trim();

    if (!projection) {
      const cached = await this.redisService.get(`matchHistoryData:${matchId}`);

      if (cached) {
        return { data: this.toDocument(JSON.parse(cached)) };
      }
    }

    const match = await this.matchHistoryRepo.findById(matchId, projection);

    if (!projection) {
      await this.redisService.set(`matchHistoryData:${matchId}`, match);
    }

    return { data: this.toDocument(match) };
  }

  async findByRoomId(
    roomId: string,
    projection?: MongoProjection,
  ): Promise<{ data: MatchHistoryFullDoc }> {
    const normalizedRoomId = roomId.trim();

    if (!projection) {
      const cached = await this.redisService.get(
        `matchHistoryData:room:${normalizedRoomId}`,
      );

      if (cached) {
        return { data: this.toDocument(JSON.parse(cached)) };
      }
    }

    const match = await this.matchHistoryRepo.findByRoomId(
      normalizedRoomId,
      projection,
    );

    if (!match) {
      throwNotFoundException('Match do not found!', normalizedRoomId);
    }

    if (!projection) {
      await this.redisService.set(
        `matchHistoryData:room:${normalizedRoomId}`,
        match,
      );
    }

    return { data: this.toDocument(match) };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<MatchHistoryFindAllResType> {
    const matches = await this.matchHistoryRepo.findAll(limit, page, all);

    return {
      data: matches.data.map((match) => this.toDocument(match)),
      total: matches.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<MatchHistoryFindAllResType> {
    const matches = await this.matchHistoryRepo.search(
      text.trim(),
      limit,
      page,
    );

    return {
      data: matches.data.map((match) => this.toDocument(match)),
      total: matches.total,
      page,
      limit,
    };
  }

  async create(dto: CreateMatchHistoryDto) {
    const findGameMode = await this.gameModeService.findById(dto.gameMode);

    if (!findGameMode?.data?.players) {
      throwNotFoundException('Game mode do not found!', dto.gameMode);
    }

    const existing = await this.matchHistoryRepo.findByRoomId(
      dto.roomId.trim(),
    );

    if (existing) {
      throw new BadRequestException('Match with room id already exist!');
    }

    const created = await this.matchHistoryRepo.create(
      removeUndefined<MatchHistoryPayload>({
        roomId: dto.roomId.trim(),
        gameMode: dto.gameMode,
        status: dto.status,
        startedAt: dto.startedAt,
        endedAt: dto.endedAt,
      }),
    );

    await this.invalidateCaches(String(created._id), created.roomId);

    return {
      message: 'Match created successfully',
      data: this.toDocument(created.toObject()),
    };
  }

  async updateById(id: string, dto: UpdateMatchHistoryDto) {
    const matchId = id.trim();
    const match = await this.matchHistoryRepo.findById(matchId);
    const updatePayload: {
      roomId?: string;
      gameMode?: Types.ObjectId;
      status?: MatchHistory['status'];
      startedAt?: Date;
      endedAt?: Date | null;
    } = {};

    if (dto.roomId) {
      const existing = await this.matchHistoryRepo.findByRoomId(dto.roomId);

      if (existing && String(existing._id) !== matchId) {
        throw new BadRequestException('Match with room id already exist!');
      }

      updatePayload.roomId = dto.roomId.trim();
    }

    if (dto.gameMode) {
      const findGameMode = await this.gameModeService.findById(dto.gameMode);

      if (!findGameMode?.data?.players) {
        throwNotFoundException('Game mode do not found!', dto.gameMode);
      }

      updatePayload.gameMode = new Types.ObjectId(dto.gameMode);
    }

    if (dto.status !== undefined) {
      updatePayload.status = dto.status;
    }

    if (dto.startedAt) {
      updatePayload.startedAt = new Date(dto.startedAt);
    }

    if (dto.endedAt !== undefined) {
      updatePayload.endedAt = dto.endedAt ? new Date(dto.endedAt) : null;
    }

    const updated = await this.matchHistoryRepo.update(matchId, updatePayload);

    await this.invalidateCaches(String(updated._id), updated.roomId);

    return {
      status: true,
      message: 'Match history updated successfully',
      data: this.toDocument(updated.toObject()),
    };
  }

  async deleteById(id: string) {
    const matchId = id.trim();
    const match = await this.matchHistoryRepo.findById(matchId, {
      _id: 1,
      roomId: 1,
    });

    await this.matchHistoryRepo.deleteById(matchId);
    await this.invalidateCaches(String(match._id), match.roomId);

    return {
      message: 'Match deleted successfully',
    };
  }

  private toDocument(
    match: MongoEntity<MatchHistory> | MatchHistoryDocument,
  ): MatchHistoryDoc {
    const id = String(match._id ?? (match as MatchHistoryDocument).id);

    return {
      id,
      roomId: match.roomId,
      gameMode: String(match.gameMode),
      status: match.status,
      startedAt: match.startedAt,
      endedAt: match.endedAt ?? null,
      createdAt: match.createdAt,
      updatedAt: match.updatedAt,
    };
  }

  private async invalidateCaches(
    matchId: string,
    roomId: string,
  ): Promise<void> {
    await Promise.all([
      this.redisService.del(`matchHistoryData:${matchId}`),
      this.redisService.del(`matchHistoryData:room:${roomId}`),
    ]);
  }

  /** True when any document still references this game mode. */
  async isGameModeUsed(gameModeId: string): Promise<boolean> {
    return this.matchHistoryRepo.existsByGameMode(gameModeId);
  }
}
