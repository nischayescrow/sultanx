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
  MatchHistoryDocument,
  MatchStatus,
} from './schemas/match-history.schema';
import {
  CreateMatchHistoryDto,
  UpdateMatchHistoryDto,
} from './dto/create-match-history.dto';
import { GamemodeService } from '../gamemode/gamemode.service';
import { isObjectIdOrHexString, Types } from 'mongoose';
import { MatchHistoryFindbyIdResType } from './types/match-history.types';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { UserService } from '../user/user.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { RedisService } from '../redis/redis.service';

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

  async findById(id: string): Promise<{ data: MatchHistoryFindbyIdResType }> {
    try {
      if (!isObjectIdOrHexString(id)) {
        throw new BadRequestException('Invalid Match Id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `matchHistoryData:${id}`,
      );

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
        room_type: findMatch.room_type,
        game_mode: findMatch.game_mode,
        status: findMatch.status,
        started_at: findMatch.started_at,
        ended_at: findMatch.ended_at,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`matchHistoryData:${id}`, data);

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
      const getDataFromRedis = await this.redisService.get(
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

      const data: MatchHistoryFindbyIdResType = {
        id: findMatch.id,
        room_id: findMatch.room_id,
        room_type: findMatch.room_type,
        game_mode: findMatch.game_mode,
        status: findMatch.status,
        started_at: findMatch.started_at,
        ended_at: findMatch.ended_at,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`matchHistoryData:room:${id}`, data);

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

        await new Promise((resolve) => {
          setTimeout(resolve, 50);
        });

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

      // update user live_status
      await this.userService.updateById(user_id, {
        live_status: UserLiveStatus.IN_GAME,
      });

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

      if (updateMatchHistoryDto.room_type !== undefined) {
        findMatch.data.room_type = updateMatchHistoryDto.room_type;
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
        room_type: findMatch.data.room_type,
        game_mode: findMatch.data.game_mode,
        status: findMatch.data.status,
        started_at: findMatch.data.started_at,
        ended_at: findMatch.data.ended_at,
      });

      //remove data in redis
      await this.redisService.del(`matchHistoryData:${findMatch.data.id}`);

      //remove data in redis
      await this.redisService.del(
        `matchHistoryData:room:${findMatch.data.room_id}`,
      );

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
      await this.redisService.del(`matchHistoryData:${findMatch.data.id}`);

      //remove data in redis
      await this.redisService.del(
        `matchHistoryData:room:${findMatch.data.room_id}`,
      );

      return {
        message: 'Match deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
