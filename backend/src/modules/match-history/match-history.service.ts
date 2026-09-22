import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import {
  MatchHistory,
  MatchHistoryDocument,
  MatchStatus,
} from './schemas/match-history.schema';
import {
  CreateMatchHistoryDto,
  UpdateMatchHistoryDto,
} from './dto/create-match-history.dto';
import { GamemodeService } from '../gamemode/gamemode.service';
import { Types } from 'mongoose';
import { MatchHistoryPayload } from './types/match-history.types';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { UserService } from '../user/user.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { FrontEndUpdateMatchDto } from './dto/front-end-update-match-history.dto';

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

  /** Match by id with optional projection; full reads use Redis before Mongo. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `matchHistoryData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<MatchHistory> = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findMatch = await this.matchHistoryRepo.findById(id, projection);

      // console.log('findById', findMatch);

      if (!findMatch) {
        console.log('Match do not found!', id);
        throw new NotFoundException('Match do not found!');
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`matchHistoryData:${id}`, findMatch);
      }

      return findMatch;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Active match for a room id; cached under a room-specific Redis key. */
  async findByRoomId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `matchHistoryData:room:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<MatchHistory> = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findMatch = await this.matchHistoryRepo.findByRoomId(
        id,
        projection,
      );

      // console.log('findById', findMatch);

      if (!findMatch) {
        console.log('Match do not found!', id);
        throw new NotFoundException('Match do not found!');
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`matchHistoryData:room:${id}`, findMatch);
      }

      return findMatch;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Idempotent room join: reuse existing CREATED match or insert history + join row. */
  async create(user_id: string, createMatchHistoryDto: CreateMatchHistoryDto) {
    try {
      let createdMatch: MatchHistoryDocument | null = null;
      let findmatch: MongoEntity<MatchHistory> | null = null;
      let gameMode: { data: { identity: string; players?: unknown } } | null =
        null;

      // Duplication match with same room id
      try {
        findmatch = await this.findByRoomId(createMatchHistoryDto.room_id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        } else {
          findmatch = null;
        }
      }

      if (!findmatch) {
        // Game mode validation (reused below for join identity)
        gameMode = await this.gameModeService.findById(
          createMatchHistoryDto.game_mode,
        );

        if (!gameMode?.data?.players) {
          console.log(
            'Game mode do not found!',
            createMatchHistoryDto.game_mode,
          );
          throw new NotFoundException('Game mode do not found!');
        }

        createdMatch = await this.matchHistoryRepo.create(
          removeUndefined<MatchHistoryPayload>({
            roomId: createMatchHistoryDto.room_id,
            gameMode: createMatchHistoryDto.game_mode,
            status: createMatchHistoryDto.status ?? MatchStatus.CREATED,
            startedAt: createMatchHistoryDto.started_at,
          }),
        );

        if (!createdMatch) {
          throw new InternalServerErrorException(
            'Error occured while creating the match!!',
          );
        }
      } else {
        // Existing room: load game mode once from the stored match
        gameMode = await this.gameModeService.findById(
          String(findmatch.gameMode),
        );

        if (!gameMode?.data?.identity) {
          throw new NotFoundException('Game mode do not found!');
        }
      }

      const matchId = findmatch
        ? String(findmatch._id)
        : createdMatch
          ? createdMatch.id
          : undefined;

      if (!matchId)
        throw new InternalServerErrorException(
          'Error occured while creating match!',
        );

      if (!gameMode?.data?.identity) {
        throw new NotFoundException('Game mode do not found!');
      }

      const joinStub = {
        match_id: matchId,
        room_type: createMatchHistoryDto.room_type,
        isPrivateRoom: createMatchHistoryDto.isPrivateRoom,
        position: 0,
        stayTop2: false,
        photoSnaps: false,
        microChlWon: [],
        finish_time_ms: 0,
        dnf_reason: 0,
        xp: 0,
        coins: 0,
        drift_score: 0,
        top_speed: 0,
      };

      await Promise.all([
        this.matchPlayerDataService.ensureJoinPlayerRow(
          user_id,
          joinStub,
          gameMode.data.identity,
        ),
        this.userService.setLiveStatus(user_id, UserLiveStatus.IN_GAME),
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

  /** Patch status/end from client; only match participants may update. */
  async updateById(
    userId: string,
    id: string,
    updateMatchHistoryDto: FrontEndUpdateMatchDto,
  ) {
    try {
      const played = await this.matchPlayerDataService.wasUserInMatch(
        userId,
        id,
      );
      if (!played) {
        throw new ForbiddenException(
          'You are not allowed to update this match history!',
        );
      }

      const updated = await this.matchHistoryRepo.update(id, {
        status: updateMatchHistoryDto.status ?? undefined,
        endedAt: updateMatchHistoryDto.ended_at
          ? new Date(updateMatchHistoryDto.ended_at)
          : undefined,
      });

      if (!updated) {
        console.log('Error occured while updating match history!', id);
        throw new NotFoundException(
          'Error occured while updating match history!',
        );
      }

      //remove data in redis
      await Promise.all([
        this.redisService.del(`matchHistoryData:${updated._id}`),
        this.redisService.del(`matchHistoryData:room:${updated.roomId}`),
      ]);

      return {
        status: true,
        message: 'Match history updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Overwrite lobby scoreboard on match-history (last settle wins).
   * Busts Redis match cache so reads see the new snapshot.
   */
  async replaceLobbyScoreboard(
    matchId: string,
    scoreboard: Array<{
      player_name: string;
      playerId: string;
      drift_score: number;
      peak_drift_speed: number;
      longest_drift_time: number;
      equipped_avatar: number;
      equipped_avatarFrame: number;
    }>,
  ): Promise<void> {
    const updated = await this.matchHistoryRepo.replaceScoreboard(
      matchId,
      scoreboard,
    );
    if (!updated) {
      throw new NotFoundException('Match do not found!');
    }
    await Promise.all([
      this.redisService.del(`matchHistoryData:${updated._id}`),
      this.redisService.del(`matchHistoryData:room:${updated.roomId}`),
    ]);
  }

  /** Admin-style full document update with game-mode and room_id validation. */
  async updateByIdDefault(
    id: string,
    updateMatchHistoryDto: UpdateMatchHistoryDto,
  ) {
    // console.log('updateMatchHistoryDto: ', updateMatchHistoryDto);
    try {
      const findMatch = await this.findById(id);

      // Duplication match with same room id
      if (updateMatchHistoryDto.room_id) {
        const findmatchByRoom = await this.matchHistoryRepo.findByRoomId(
          updateMatchHistoryDto.room_id,
        );

        if (findmatchByRoom) {
          throw new BadRequestException('Match with room id already exist!');
        }

        findMatch.roomId = updateMatchHistoryDto.room_id;
      }

      // Game mode validation
      if (updateMatchHistoryDto.game_mode) {
        const findGameMode = await this.gameModeService.findById(
          updateMatchHistoryDto.game_mode,
        );

        if (!findGameMode || !findGameMode.data || !findGameMode.data.players) {
          console.log(
            'Game mode do not found!',
            updateMatchHistoryDto.game_mode,
          );
          throw new NotFoundException('Game mode do not found!');
        }

        findMatch.gameMode = new Types.ObjectId(
          updateMatchHistoryDto.game_mode,
        );
      }

      if (updateMatchHistoryDto.status !== undefined) {
        findMatch.status = updateMatchHistoryDto.status;
      }

      if (updateMatchHistoryDto.started_at) {
        findMatch.startedAt = new Date(updateMatchHistoryDto.started_at);
      }

      if (updateMatchHistoryDto.ended_at) {
        findMatch.endedAt = new Date(updateMatchHistoryDto.ended_at);
      }

      const updated = await this.matchHistoryRepo.update(id, {
        roomId: findMatch.roomId,
        gameMode: findMatch.gameMode,
        status: findMatch.status,
        startedAt: findMatch.startedAt,
        endedAt: findMatch.endedAt,
      });

      if (!updated) {
        console.log('Error occured while updating match history!', id);
        throw new NotFoundException(
          'Error occured while updating match history!',
        );
      }

      //remove data in redis
      await Promise.all([
        this.redisService.del(`matchHistoryData:${findMatch._id}`),
        this.redisService.del(`matchHistoryData:room:${findMatch.roomId}`),
      ]);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Remove match history and clear both id- and room-keyed Redis entries. */
  async deleteById(id: string) {
    try {
      const [findMatch, deleted] = await Promise.all([
        this.findById(id, { _id: 1, roomId: 1 }),
        this.matchHistoryRepo.delete(id),
      ]);

      await Promise.all([
        //remove data in redis
        this.redisService.del(`matchHistoryData:${findMatch._id}`),
        this.redisService.del(`matchHistoryData:room:${findMatch.roomId}`),
      ]);

      return {
        message: 'Match deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
