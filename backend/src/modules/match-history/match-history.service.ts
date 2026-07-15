import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { GamemodeService } from '../gamemode/gamemode.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RedisService } from '../redis/redis.service';
import { UserService } from '../user/user.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import {
  AdminCreateMatchHistoryDto,
  AdminUpdateMatchHistoryDto,
  CreateMatchHistoryDto,
} from './dto/create-match-history.dto';
import { FrontEndUpdateMatchDto } from './dto/front-end-update-match-history.dto';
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
    private readonly gameModeService: GamemodeService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matchPlayerDataService: MatchPlayerDataService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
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
      throw new NotFoundException('Match do not found!');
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
    const matches = await this.matchHistoryRepo.search(text.trim(), limit, page);

    return {
      data: matches.data.map((match) => this.toDocument(match)),
      total: matches.total,
      page,
      limit,
    };
  }

  async create(user_id: string, createMatchHistoryDto: CreateMatchHistoryDto) {
    try {
      let createdMatch: MatchHistoryDocument | null = null;
      let findmatch: { data: MatchHistoryFullDoc } | null = null;

      try {
        findmatch = await this.findByRoomId(createMatchHistoryDto.room_id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }

        findmatch = null;
      }

      if (!findmatch) {
        const findGameMode = await this.gameModeService.findById(
          createMatchHistoryDto.game_mode,
        );

        if (!findGameMode?.data?.players) {
          throw new NotFoundException('Game mode do not found!');
        }

        await new Promise((resolve) => {
          setTimeout(resolve, 50);
        });

        createdMatch = await this.matchHistoryRepo.create(
          removeUndefined<MatchHistoryPayload>({
            roomId: createMatchHistoryDto.room_id,
            gameMode: createMatchHistoryDto.game_mode,
            status: createMatchHistoryDto.status,
            startedAt: createMatchHistoryDto.started_at,
            endedAt: createMatchHistoryDto.ended_at,
          }),
        );

        if (!createdMatch) {
          throw new InternalServerErrorException(
            'Error occured while creating the match!!',
          );
        }
      }

      const matchId = findmatch
        ? findmatch.data.id
        : createdMatch
          ? createdMatch.id
          : undefined;

      if (!matchId) {
        throw new InternalServerErrorException(
          'Error occured while creating match!',
        );
      }

      await Promise.all([
        this.matchPlayerDataService.create(user_id, {
          matchId,
          roomType: createMatchHistoryDto.room_type,
          isPrivateRoom: createMatchHistoryDto.isPrivateRoom,
          isMaster: false,
          position: 0,
          stayTop2: false,
          photoSnaps: false,
          microChlWon: 0,
          finished: false,
          finishTimeSec: 0,
          dnfReason: 0,
          xp: 0,
          coins: 0,
          driftScore: 0,
          topSpeed: 0,
          nitroUsage: 0,
          crashes: 0,
        }),
        this.userService.updateById(user_id, {
          liveStatus: UserLiveStatus.IN_GAME,
        }),
      ]);

      return {
        message: 'Match created successfully',
        match_id: matchId,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async createAdmin(dto: AdminCreateMatchHistoryDto) {
    const findGameMode = await this.gameModeService.findById(dto.gameMode);

    if (!findGameMode?.data?.players) {
      throw new NotFoundException('Game mode do not found!');
    }

    const existing = await this.matchHistoryRepo.findByRoomId(dto.roomId.trim());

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

  async updateById(id: string, updateMatchHistoryDto: FrontEndUpdateMatchDto) {
    const updated = await this.matchHistoryRepo.update(id.trim(), {
      status: updateMatchHistoryDto.status ?? undefined,
      endedAt: updateMatchHistoryDto.ended_at
        ? new Date(updateMatchHistoryDto.ended_at)
        : undefined,
    });

    await this.invalidateCaches(String(updated._id), updated.roomId);

    return {
      status: true,
      message: 'Match history updated successfully',
    };
  }

  async updateByIdAdmin(id: string, dto: AdminUpdateMatchHistoryDto) {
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
        throw new NotFoundException('Game mode do not found!');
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
}
