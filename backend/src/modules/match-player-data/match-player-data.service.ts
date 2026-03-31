import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { GamemodeService } from '../gamemode/gamemode.service';
import { UserService } from '../user/user.service';
import { isObjectIdOrHexString, Types } from 'mongoose';
import {
  DoNotFinishReason,
  MatchPlayerDataDocument,
} from './schemas/match-players-data.schema';
import { CreateMatchPlayerDataDto } from './dto/create-match-player-data.dto';
import { UpdateMatchPlayerDataDto } from './dto/update-match-player-data.dto';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { MatchHistoryService } from '../match-history/match-history.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { RecentActivityType } from '../recent-player/schemas/recent-player.schema';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import {
  LeaderboardScope,
  LeaderboardTimeFilters,
} from '../leaderboard/schemas/leaderboard.schema';

@Injectable()
export class MatchPlayerDataService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly matchPlayerDataRepo: MatchPlayerDataRepository,
    private readonly gameModeService: GamemodeService,
    private readonly userService: UserService,
    private readonly matchHistoryService: MatchHistoryService,
    private readonly recentPlayerService: RecentPlayerService,
    private readonly leaderboardService: LeaderboardService,
  ) {}

  private addingRecentPlayerFlag: boolean = false;

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`matchPlayersData:${id}`);

      if (getDataFromRedis) {
        console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayer = await this.matchPlayerDataRepo.findById(id);

      // console.log('findById', findMatch);

      if (!findPlayer) {
        throw new NotFoundException('Player data do not found!');
      }

      const data: Partial<MatchPlayerDataDocument> & { id: string } = {
        id: findPlayer.id,
        user_id: findPlayer.user_id,
        match_id: findPlayer.match_id,
        is_master: findPlayer.is_master,
        car_id: findPlayer.car_id,
        position: findPlayer.position,
        finished: findPlayer.finished,
        finish_time_ms: findPlayer.finish_time_ms,
        dnf_reason: findPlayer.dnf_reason,
        xp: findPlayer.xp,
        coins: findPlayer.coins,
        drift_score: findPlayer.drift_score,
        top_speed: findPlayer.top_speed,
        nitro_usage: findPlayer.nitro_usage,
        crashes: findPlayer.crashes,
        createdAt: findPlayer.createdAt,
        updatedAt: findPlayer.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `matchPlayersData:${id}`,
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
        `matchPlayersData:user:${id}`,
      );

      if (getDataFromRedis) {
        console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findMatchs = await this.matchPlayerDataRepo.findByUserId(id);

      // console.log('findById', findMatch);

      if (!findMatchs || findMatchs.length <= 0) {
        throw new NotFoundException('Players data do not found!');
      }

      let data: Partial<MatchPlayerDataDocument> & { id: string }[] = [];

      data = findMatchs.map((pl) => ({
        id: pl.id,
        user_id: pl.user_id,
        match_id: pl.match_id,
        is_master: pl.is_master,
        car_id: pl.car_id,
        position: pl.position,
        finished: pl.finished,
        finish_time_ms: pl.finish_time_ms,
        dnf_reason: pl.dnf_reason,
        xp: pl.xp,
        coins: pl.coins,
        drift_score: pl.drift_score,
        top_speed: pl.top_speed,
        nitro_usage: pl.nitro_usage,
        crashes: pl.crashes,
        createdAt: pl.createdAt,
        updatedAt: pl.updatedAt,
      }));

      //Store data in redis for 4 hr
      await this.redis.set(
        `matchPlayersData:user:${id}`,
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

  async findByMatchId(match_id: string, user_id: string | undefined) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `matchPlayersData:match:${match_id}:${user_id}`,
      );

      if (getDataFromRedis) {
        console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      let findPlayers:
        | MatchPlayerDataDocument
        | null
        | MatchPlayerDataDocument[] = [];

      if (user_id) {
        if (!isObjectIdOrHexString(user_id)) {
          throw new BadRequestException('Invalid user id!');
        }

        findPlayers = await this.matchPlayerDataRepo.findByUserIdAndMatchId(
          user_id,
          match_id,
        );

        if (!findPlayers) {
          throw new NotFoundException('Player data do not found!');
        }

        const data: Partial<MatchPlayerDataDocument> & { id: string } = {
          id: findPlayers.id,
          user_id: findPlayers.user_id,
          match_id: findPlayers.match_id,
          is_master: findPlayers.is_master,
          car_id: findPlayers.car_id,
          position: findPlayers.position,
          finished: findPlayers.finished,
          finish_time_ms: findPlayers.finish_time_ms,
          dnf_reason: findPlayers.dnf_reason,
          xp: findPlayers.xp,
          coins: findPlayers.coins,
          drift_score: findPlayers.drift_score,
          top_speed: findPlayers.top_speed,
          nitro_usage: findPlayers.nitro_usage,
          crashes: findPlayers.crashes,
          createdAt: findPlayers.createdAt,
          updatedAt: findPlayers.updatedAt,
        };

        //Store data in redis for 4 hr
        await this.redis.set(
          `matchPlayersData:match:${match_id}:${user_id}`,
          JSON.stringify(data),
          'EX',
          4 * 60 * 60,
        );

        return data;
      } else {
        //Get data from redis if exist
        const getDataFromRedis = await this.redis.get(
          `matchPlayersData:match:${match_id}`,
        );

        if (getDataFromRedis) {
          console.log('From redis');
          const data = JSON.parse(getDataFromRedis);

          return { data };
        }

        findPlayers = await this.matchPlayerDataRepo.findByMatchId(match_id);

        if (!findPlayers || findPlayers.length <= 0) {
          throw new NotFoundException('Players data do not found!');
        }

        let data: Partial<MatchPlayerDataDocument> & { id: string }[] = [];

        data = findPlayers.map((pl) => ({
          id: pl.id,
          user_id: pl.user_id,
          match_id: pl.match_id,
          is_master: pl.is_master,
          car_id: pl.car_id,
          position: pl.position,
          finished: pl.finished,
          finish_time_ms: pl.finish_time_ms,
          dnf_reason: pl.dnf_reason,
          xp: pl.xp,
          coins: pl.coins,
          drift_score: pl.drift_score,
          top_speed: pl.top_speed,
          nitro_usage: pl.nitro_usage,
          crashes: pl.crashes,
          createdAt: pl.createdAt,
          updatedAt: pl.updatedAt,
        }));

        //Store data in redis for 4 hr
        await this.redis.set(
          `matchPlayersData:match:${match_id}`,
          JSON.stringify(data),
          'EX',
          4 * 60 * 60,
        );

        return {
          data,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getMatchScoreBoard(match_id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `matchScoreBoardData:match:${match_id}`,
      );

      if (getDataFromRedis) {
        console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayers =
        await this.matchPlayerDataRepo.findByMatchId(match_id);

      // console.log('findById', findMatch);

      if (!findPlayers || findPlayers.length <= 0) {
        throw new NotFoundException('Player data do not found!');
      }

      const data = await Promise.all(
        findPlayers.map(async (usr) => {
          const findUser = await this.userService.findById(String(usr.user_id));

          if (!findUser || !findUser.data) {
            throw new NotFoundException('User do not found!');
          }

          return {
            user_id: findUser.data.id,
            first_name: findUser.data.first_name,
            last_name: findUser.data.last_name,
            drift_score: usr.drift_score,
            xp: usr.xp,
            coins: usr.coins,
          };
        }),
      );

      //Store data in redis for 4 hr
      await this.redis.set(
        `matchScoreBoardData:match:${match_id}`,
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

  async addRecentPlayers(user_id: string, match_id: string) {
    try {
      if (this.addingRecentPlayerFlag) {
        setTimeout(() => this.addRecentPlayers(user_id, match_id), 1000);
      }

      this.addingRecentPlayerFlag = true;

      console.log('addRecentPlayers-triggered');

      const findMatch = await this.matchHistoryService.findById(match_id);

      console.log('findMatch:', findMatch);

      if (!findMatch) {
        throw new NotFoundException('Match do not found!');
      }

      const findPlayers =
        await this.matchPlayerDataRepo.findByMatchId(match_id);

      console.log('findPlayers:', findPlayers);

      if (findPlayers && findPlayers.length > 0) {
        const users = findPlayers
          .map((u) => String(u.user_id))
          .filter((usr) => usr !== user_id);
        console.log('users: ', users);

        for (let fUser of users) {
          const data = await this.recentPlayerService.create(user_id, {
            recent_player_id: fUser,
            recent_activity: RecentActivityType.MATCH,
            meta_data: {
              match_id,
            },
          });

          console.log('fUser:', fUser, 'data: ', data);
        }
      }
    } catch (error) {
      console.log(error);
      throw error;
    } finally {
      this.addingRecentPlayerFlag = false;
    }
  }

  async create(
    user_id: string,
    createMatchPlayerDataDto: CreateMatchPlayerDataDto,
  ) {
    console.log('createMatchPlayerDataDto: ', createMatchPlayerDataDto);

    try {
      const findUser = await this.userService.findById(user_id);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findMatch = await this.matchHistoryService.findById(
        createMatchPlayerDataDto.match_id,
      );

      if (!findMatch) {
        throw new NotFoundException('Match do not found!');
      }

      await this.matchPlayerDataRepo.create({
        user_id,
        ...createMatchPlayerDataDto,
      });

      // update user profile
      await this.userService.updateById(user_id, {
        totalXp: (findUser.data.totalXp ?? 0) + createMatchPlayerDataDto.xp,
        totalCoins:
          (findUser.data.totalCoins ?? 0) + createMatchPlayerDataDto.coins,
      });

      // <===================== update user global leaderBoard =====================>
      const findUserGlobalLeaderBoard =
        await this.leaderboardService.findByUserId(
          findUser.data.id,
          LeaderboardScope.GLOBAL,
        );

      console.log('findUserGlobalLeaderBoard: ', findUserGlobalLeaderBoard);

      if (!findUserGlobalLeaderBoard || !findUserGlobalLeaderBoard.data) {
        throw new InternalServerErrorException(
          'User global leaderboard do not found!',
        );
      }

      const globalUpdated = await this.leaderboardService.updateById(
        findUserGlobalLeaderBoard.data.id,
        {
          totalDriftScore:
            (findUserGlobalLeaderBoard.data.totalDriftScore ?? 0) +
            createMatchPlayerDataDto.drift_score,
          totalXp:
            (findUserGlobalLeaderBoard.data.totalXp ?? 0) +
            createMatchPlayerDataDto.xp,
        },
      );

      // console.log('globalUpdated: ', globalUpdated);

      [
        LeaderboardTimeFilters.DAILY,
        LeaderboardTimeFilters.WEEKLY,
        LeaderboardTimeFilters.MONTHLY,
      ].map(async (flt) => {
        await this.leaderboardService.updateTimeBasedLeaderboardByUser(
          findUser.data?.id as string,
          {
            scope: LeaderboardScope.GLOBAL,
            filter: flt,
            driftScore: createMatchPlayerDataDto.drift_score,
            xp: createMatchPlayerDataDto.xp,
          },
        );
      });

      // <===================== update user mode leaderBoards =====================>
      const findUserModeLeaderBoard =
        await this.leaderboardService.findByUserId(
          findUser.data.id,
          LeaderboardScope.MODE,
          String(findMatch.data.game_mode),
        );

      console.log('findUserModeLeaderBoard: ', findUserModeLeaderBoard);

      if (!findUserModeLeaderBoard || !findUserModeLeaderBoard.data) {
        throw new InternalServerErrorException(
          'User global leaderboard do not found!',
        );
      }

      const modeUpdated = await this.leaderboardService.updateById(
        findUserModeLeaderBoard.data.id,
        {
          totalDriftScore:
            (findUserModeLeaderBoard.data.totalDriftScore ?? 0) +
            createMatchPlayerDataDto.drift_score,
          totalXp:
            (findUserModeLeaderBoard.data.totalXp ?? 0) +
            createMatchPlayerDataDto.xp,
        },
      );

      // console.log('modeUpdated: ', modeUpdated);

      //add all other players in recent players list
      setTimeout(
        () =>
          this.addRecentPlayers(findUser.data?.id as string, findMatch.data.id),
        10 * 1000,
      );

      return {
        message: 'Player data added successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updateMatchHistoryDto: UpdateMatchPlayerDataDto,
  ) {
    try {
      const findPlayerData = await this.findById(id);

      if (!findPlayerData) {
        throw new NotFoundException('Players data do not found!');
      }

      const findPlayers = await this.matchPlayerDataRepo.findByMatchId(
        String(findPlayerData.data.match_id),
      );

      if (
        findPlayers &&
        findPlayers.length > 0 &&
        updateMatchHistoryDto.position !== undefined
      ) {
        const dupPosition = findPlayers.some(
          (pl) => pl.position === updateMatchHistoryDto.position,
        );

        if (dupPosition) {
          throw new BadRequestException(
            'Player can not have same position in match!',
          );
        }
      }

      if (
        updateMatchHistoryDto.dnf_reason !== undefined &&
        updateMatchHistoryDto.finished !== false &&
        findPlayerData.data.finished
      ) {
        throw new BadRequestException(
          'Player have finished as true so he cannot have dnf_reason!',
        );
      }

      await this.matchPlayerDataRepo.update(id, updateMatchHistoryDto);

      //remove data in redis
      await this.redis.del(`matchPlayersData:${id}`);

      await this.redis.del(`matchPlayersData:user:${id}`);

      await this.redis.del(
        `matchPlayersData:match:${findPlayerData.data.match_id}:${findPlayerData.data.user_id}`,
      );

      await this.redis.del(
        `matchScoreBoardData:match:${findPlayerData.data.match_id}`,
      );

      return {
        status: true,
        message: 'Player data updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findPlayerData = await this.findById(id);

      // console.log('UpdateId: ', id);

      await this.matchPlayerDataRepo.delete(id);

      //remove data in redis
      await this.redis.del(`matchPlayersData:${id}`);

      await this.redis.del(`matchPlayersData:user:${id}`);

      await this.redis.del(
        `matchPlayersData:match:${findPlayerData.data.match_id}:${findPlayerData.data.user_id}`,
      );

      await this.redis.del(
        `matchScoreBoardData:match:${findPlayerData.data.match_id}`,
      );

      return {
        message: 'Player data deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
