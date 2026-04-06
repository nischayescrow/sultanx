import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import {
  DoNotFinishReason,
  MatchHistory,
  MatchHistoryDocument,
  MatchStatus,
} from './schemas/match-history.schema';
import { CreateMatchHistoryDto } from './dto/create-match-history.dto';
import { UpdateMatchHistoryDto } from './dto/update-match-history.dto';
import { GamemodeService } from '../gamemode/gamemode.service';
import { isObjectIdOrHexString, Types } from 'mongoose';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { MatchHistoryFindbyIdResType } from './types/match-history.types';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RecentActivityType } from '../recent-player/schemas/recent-player.schema';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { PLayerMatchDataType } from '../match-player-data/types/match-player-data.types';

@Injectable()
export class MatchHistoryService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly matchHistoryRepo: MatchHistoryRepository,
    private readonly gameModeService: GamemodeService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matchPlayerDataService: MatchPlayerDataService,
    private readonly recentPlayerService: RecentPlayerService,
  ) {}

  async findById(id: string): Promise<{ data: MatchHistoryFindbyIdResType }> {
    try {
      if (!isObjectIdOrHexString(id)) {
        throw new BadRequestException('Invalid Match Id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`matchHistoryData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: MatchHistoryFindbyIdResType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findMatch = await this.matchHistoryRepo.findById(id);

      // console.log('findById', findMatch);

      if (!findMatch) {
        throw new NotFoundException('Match do not found!');
      }

      const data: MatchHistoryFindbyIdResType = {
        id: findMatch.id,
        room_id: findMatch.room_id,
        game_mode: findMatch.game_mode,
        status: findMatch.status,
        started_at: findMatch.started_at,
        ended_at: findMatch.ended_at,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `matchHistoryData:${id}`,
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

  async findByRoomId(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `matchHistoryData:room:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findMatch = await this.matchHistoryRepo.findByRoomId(id);

      // console.log('findById', findMatch);

      if (!findMatch) {
        throw new NotFoundException('Match do not found!');
      }

      const data: Partial<MatchHistoryDocument> & { id: string } = {
        id: findMatch.id,
        room_id: findMatch.room_id,
        game_mode: findMatch.game_mode,
        status: findMatch.status,
        started_at: findMatch.started_at,
        ended_at: findMatch.ended_at,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `matchHistoryData:room:${id}`,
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

  async create(user_id: string, createMatchHistoryDto: CreateMatchHistoryDto) {
    // console.log('createMatchHistoryDto: ', createMatchHistoryDto);

    try {
      let createdMatch: MatchHistoryDocument | null = null;

      // Duplication match with same room id
      const findmatch = await this.matchHistoryRepo.findByRoomId(
        createMatchHistoryDto.room_id,
      );

      if (!findmatch) {
        // Game mode validation
        const findGameMode = await this.gameModeService.findById(
          createMatchHistoryDto.game_mode,
        );

        if (!findGameMode || !findGameMode.data || !findGameMode.data.players) {
          throw new NotFoundException('Game mode do not found!');
        }

        // map_id validation go Headers....

        createdMatch = await this.matchHistoryRepo.create(
          createMatchHistoryDto,
        );

        if (!createdMatch) {
          throw new InternalServerErrorException(
            'Error occured while creating the match!!',
          );
        }
      }

      const matchId = findmatch ? findmatch.id : (createdMatch?.id as string);

      //Add the players match data with default values
      await this.matchPlayerDataService.create(user_id, {
        match_id: matchId,
        is_master: false,
        car_id: '',
        position: 0,
        finished: false,
        finish_time_ms: 0,
        dnf_reason: 0,
        xp: 0,
        coins: 0,
        drift_score: 0,
        top_speed: 0,
        nitro_usage: 0,
        crashes: 0,
      });

      const newPlayer = (await this.matchPlayerDataService.findByMatchId(
        matchId,
        user_id,
      )) as { data: PLayerMatchDataType };

      //Add all other players as recent players who has not finished the race till now
      const players = await this.matchPlayerDataService.findByMatchId(matchId);

      if (
        players &&
        players.data &&
        Array.isArray(players.data) &&
        players.data.length > 0
      ) {
        const activePlayers = players.data.filter(
          (ply) =>
            (ply.updatedAt as Date) > (newPlayer.data.createdAt as Date) &&
            String(ply.user_id) !== user_id,
        );

        if (activePlayers.length >= 1) {
          await Promise.all(
            activePlayers.map(async (pl) => {
              await this.recentPlayerService.create(user_id, {
                recent_player_id: String(pl.user_id),
                recent_activity: RecentActivityType.MATCH,
                meta_data: {
                  match_id: matchId,
                },
              });
            }),
          );
        }
      }

      return {
        message: 'Match created successfully',
        match_id: matchId,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateMatchHistoryDto: UpdateMatchHistoryDto) {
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

        findMatch.data.room_id = updateMatchHistoryDto.room_id;
      }

      // Game mode validation
      if (updateMatchHistoryDto.game_mode) {
        const findGameMode = await this.gameModeService.findById(
          updateMatchHistoryDto.game_mode,
        );

        if (!findGameMode || !findGameMode.data || !findGameMode.data.players) {
          throw new NotFoundException('Game mode do not found!');
        }

        findMatch.data.game_mode = new Types.ObjectId(
          updateMatchHistoryDto.game_mode,
        );
      }

      if (
        updateMatchHistoryDto.status !== undefined &&
        updateMatchHistoryDto.status >= 0
      ) {
        findMatch.data.status = updateMatchHistoryDto.status;
      }

      if (updateMatchHistoryDto.started_at) {
        findMatch.data.started_at = new Date(updateMatchHistoryDto.started_at);
      }

      if (updateMatchHistoryDto.ended_at) {
        findMatch.data.ended_at = new Date(updateMatchHistoryDto.ended_at);
      }

      await this.matchHistoryRepo.update(id, {
        room_id: findMatch.data.room_id,
        game_mode: findMatch.data.game_mode,
        status: findMatch.data.status,
        started_at: findMatch.data.started_at,
        ended_at: findMatch.data.ended_at,
      });

      //remove data in redis
      await this.redis.del(`matchHistoryData:${findMatch.data.id}`);

      //remove data in redis
      await this.redis.del(`matchHistoryData:room:${findMatch.data.room_id}`);

      return {
        status: true,
        message: 'Match history updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findMatch = await this.findById(id);

      // console.log('UpdateId: ', id);

      await this.matchHistoryRepo.delete(id);

      //remove data in redis
      await this.redis.del(`matchHistoryData:${findMatch.data.id}`);

      //remove data in redis
      await this.redis.del(`matchHistoryData:room:${findMatch.data.room_id}`);

      return {
        message: 'Match deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
