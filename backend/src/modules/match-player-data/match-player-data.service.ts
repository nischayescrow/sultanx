import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { GamemodeService } from '../gamemode/gamemode.service';
import { UserService } from '../user/user.service';
import { isObjectIdOrHexString } from 'mongoose';
import {
  MatchDataHistoryGameMode,
  MatchPlayerDataDocument,
  RoomType,
} from './schemas/match-players-data.schema';
import {
  CreateMatchPlayerDataDto,
  UpdateMatchPlayerDataDto,
} from './dto/create-match-player-data.dto';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { MatchHistoryService } from '../match-history/match-history.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { RecentActivityType } from '../recent-player/schemas/recent-player.schema';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import {
  PLayerMatchDataType,
  UserMatchHistoryDocs,
} from './types/match-player-data.types';
import { ConvertMiliseconds, ConvertSeconds } from '@/utils/helperFunctions';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { AchievementService } from '../achievement/achievement.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { CompletedAchmDoc } from '../achievement-progress/types/achievement-progress.type';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class MatchPlayerDataService {
  constructor(
    private readonly matchPlayerDataRepo: MatchPlayerDataRepository,
    private readonly gameModeService: GamemodeService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => MatchHistoryService))
    private readonly matchHistoryService: MatchHistoryService,
    @Inject(forwardRef(() => RecentPlayerService))
    private readonly recentPlayerService: RecentPlayerService,
    private readonly leaderboardService: LeaderboardService,
    @Inject(forwardRef(() => AchievementProgressService))
    private readonly achmProgressService: AchievementProgressService,
    @Inject(forwardRef(() => PlayerRankService))
    private readonly playerRankService: PlayerRankService,
    private readonly gameSettService: GameSettingService,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `matchPlayersData:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: PLayerMatchDataType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayer = await this.matchPlayerDataRepo.findById(id);

      // console.log('findById', findMatch);

      if (!findPlayer) {
        throw new NotFoundException('Player data do not found!');
      }

      const data: PLayerMatchDataType = {
        id: findPlayer.id,
        user_id: findPlayer.user_id,
        match_id: findPlayer.match_id,
        room_type: findPlayer.room_type,
        is_master: findPlayer.is_master,
        car_id: findPlayer.car_id,
        position: findPlayer.position,
        stayTop2: findPlayer.stayTop2,
        photoSnaps: findPlayer.photoSnaps,
        microChlWon: findPlayer.microChlWon,
        finished: findPlayer.finished,
        finish_time_ms: findPlayer.finish_time_ms,
        finishedAt: findPlayer.finishedAt,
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
      await this.redisService.set(`matchPlayersData:${id}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAllByUserId(user_id: string): Promise<MatchPlayerDataDocument[]> {
    try {
      const findMatchs =
        await this.matchPlayerDataRepo.findByUserIdAll(user_id);

      return findMatchs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    id: string,
    room_type: RoomType = RoomType.ONLINE_ROOM,
    game_mode: number = 0,
    limit: number = 50,
    page: number = 1,
  ) {
    try {
      // console.log('findByUserId-input: ', room_type, game_mode, limit, page);
      const userLang = await this.gameSettService.getUserLang(id);

      // console.log('userLang: ', userLang);

      const findGameMode = await this.gameModeService.findByIdentity(
        MatchDataHistoryGameMode[game_mode],
      );

      // console.log('findGameMode: ', findGameMode);

      const findMatchs = await this.matchPlayerDataRepo.findByUserId(
        id,
        room_type,
        findGameMode.id,
        limit,
        page,
      );

      console.log('findByUserId-findMatchs', findMatchs);

      if (!findMatchs || !findMatchs.data || findMatchs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      let data: UserMatchHistoryDocs[] = [];

      const results = await Promise.all(
        findMatchs.data.map(async (mt) => {
          try {
            return {
              id: String(mt._id),
              match_id: String(mt.match_id),
              mode_name: await this.localService.translate(
                findGameMode.name,
                userLang,
              ),
              drift_score: mt.drift_score,
              xp: mt.xp,
              coins: mt.coins,
              play_time: ConvertSeconds(mt.finish_time_ms),
              createdAt: mt.createdAt as Date,
            };
          } catch (error) {
            console.log(error);
            if (error instanceof NotFoundException) {
              return null;
            }
            throw error;
          }
        }),
      );

      data.push(...results.filter((result) => result !== null));

      return {
        data,
        total: findMatchs.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserAndModeId(
    user_id: string,
    game_mode: string,
  ): Promise<MatchPlayerDataDocument[]> {
    try {
      const findMatchs =
        await this.matchPlayerDataRepo.findByUserIdAll(user_id);

      const results = await Promise.all(
        findMatchs.map(async (mt) => {
          try {
            const findMatch = await this.matchHistoryService.findById(
              String(mt.match_id),
            );

            if (String(findMatch.data.game_mode) === game_mode) return mt;
            else return null;
          } catch (error) {
            console.log(error);
            if (error instanceof NotFoundException) {
              return null;
            }
            throw error;
          }
        }),
      );

      return results.filter((doc) => doc !== null);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByMatchId(match_id: string, user_id?: string) {
    try {
      let findPlayers:
        | MatchPlayerDataDocument
        | null
        | MatchPlayerDataDocument[] = [];

      if (user_id) {
        if (!isObjectIdOrHexString(user_id)) {
          throw new BadRequestException('Invalid user id!');
        }

        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `matchPlayersData:match:${match_id}:${user_id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: PLayerMatchDataType = JSON.parse(getDataFromRedis);

          return { data };
        }

        findPlayers = await this.matchPlayerDataRepo.findByUserIdAndMatchId(
          user_id,
          match_id,
        );

        if (!findPlayers) {
          throw new NotFoundException('Player data do not found!');
        }

        const data: PLayerMatchDataType = {
          id: findPlayers.id,
          user_id: findPlayers.user_id,
          match_id: findPlayers.match_id,
          room_type: findPlayers.room_type,
          is_master: findPlayers.is_master,
          car_id: findPlayers.car_id,
          position: findPlayers.position,
          finished: findPlayers.finished,
          finish_time_ms: findPlayers.finish_time_ms,
          finishedAt: findPlayers.finishedAt,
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
        await this.redisService.set(
          `matchPlayersData:match:${match_id}:${user_id}`,
          data,
        );

        return { data };
      } else {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `matchPlayersData:match:${match_id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: PLayerMatchDataType = JSON.parse(getDataFromRedis);

          return { data };
        }

        findPlayers = await this.matchPlayerDataRepo.findByMatchId(match_id);

        if (!findPlayers || findPlayers.length <= 0) {
          throw new NotFoundException('Players data do not found!');
        }

        let data: PLayerMatchDataType[] = [];

        data = findPlayers.map((pl) => ({
          id: pl.id,
          user_id: pl.user_id,
          match_id: pl.match_id,
          room_type: pl.room_type,
          is_master: pl.is_master,
          car_id: pl.car_id,
          position: pl.position,
          finished: pl.finished,
          finish_time_ms: pl.finish_time_ms,
          finishedAt: pl.finishedAt,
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
        await this.redisService.set(`matchPlayersData:match:${match_id}`, data);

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
      const getDataFromRedis = await this.redisService.get(
        `matchScoreBoardData:match:${match_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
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
      await this.redisService.set(
        `matchScoreBoardData:match:${match_id}`,
        data,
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
    createMatchPlayerDataDto: CreateMatchPlayerDataDto,
  ) {
    // console.log(`Player data received:${user_id}: `, createMatchPlayerDataDto);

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

      //remove data in redis
      await this.redisService.del(
        `matchPlayersData:match:${findMatch.data.id}:${findUser.data.id}`,
      );

      await this.redisService.del(
        `matchScoreBoardData:match:${findMatch.data.id}`,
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
  ): Promise<{
    status: boolean;
    userAchieved: CompletedAchmDoc[] | undefined;
  }> {
    try {
      const findPlayerData = await this.findById(id);

      if (!findPlayerData) {
        throw new NotFoundException('Players data do not found!');
      }

      if (findPlayerData.data.finishedAt === null) {
        updateMatchHistoryDto.finishedAt = new Date(Date.now());
      }

      const findPlayers = await this.matchPlayerDataRepo.findByMatchId(
        String(findPlayerData.data.match_id),
      );

      const updatedMatchData = await this.matchPlayerDataRepo.update(
        id,
        updateMatchHistoryDto,
      );

      if (!updatedMatchData)
        throw new InternalServerErrorException(
          'Error occured while updating Player Match Data!',
        );

      //<========== Updating the Achievements ==========>
      const userAchievement =
        await this.achmProgressService.updateAchievement(updatedMatchData);

      //<========== Updating Player Rank ==========>
      // await this.playerRankService.updatePlayerRank(
      //   String(findPlayerData.data.user_id),
      // );

      //remove data in redis
      await this.redisService.del(`matchPlayersData:${id}`);

      await this.redisService.del(
        `matchPlayersData:match:${findPlayerData.data.match_id}:${findPlayerData.data.user_id}`,
      );

      await this.redisService.del(
        `matchScoreBoardData:match:${findPlayerData.data.match_id}`,
      );

      return {
        status: true,
        userAchieved:
          userAchievement.userAchieved.length > 0
            ? userAchievement.userAchieved
            : undefined,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateByUserIdAndMatchId(
    user_id: string,
    updateMatchHistoryDto: UpdateMatchPlayerDataDto,
  ) {
    try {
      // console.log('updateMatchHistoryDto: ', updateMatchHistoryDto);

      //<========== Update user live_status ==========>
      await this.userService.updateById(user_id, {
        live_status: UserLiveStatus.ONLINE,
      });

      const findUser = await this.userService.findById(user_id, true);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      if (!updateMatchHistoryDto.match_id) {
        throw new BadRequestException('Match id required!');
      }

      const findMatch = await this.matchHistoryService.findById(
        updateMatchHistoryDto.match_id,
      );

      const findPlayer = await this.matchPlayerDataRepo.findByUserIdAndMatchId(
        user_id,
        updateMatchHistoryDto.match_id,
      );

      if (!findPlayer) {
        throw new InternalServerErrorException(
          'Player data document do not found!',
        );
      }

      if (
        (updateMatchHistoryDto.xp !== undefined &&
          updateMatchHistoryDto.xp > 0) ||
        (updateMatchHistoryDto.coins !== undefined &&
          updateMatchHistoryDto.coins > 0) ||
        (updateMatchHistoryDto.drift_score !== undefined &&
          updateMatchHistoryDto.drift_score > 0)
      ) {
        //<==================== Update user profile ====================>
        // console.log('Updating the user profile...');
        await this.userService.updateById(user_id, {
          totalXp:
            (findUser.data.totalXp ?? 0) + (updateMatchHistoryDto.xp ?? 0),
          totalCoins:
            (findUser.data.totalCoins ?? 0) +
            (updateMatchHistoryDto.coins ?? 0),
          totalDriftScore:
            (findUser.data.totalDriftScore ?? 0) +
            (updateMatchHistoryDto.drift_score ?? 0),
        });

        //<==================== Update leaderboards ====================>
        // console.log('Updating the user leaderboard...');
        await this.leaderboardService.updateUserLeaderBoards({
          user_id,
          game_mode: String(findMatch.data.game_mode),
          driftScore: updateMatchHistoryDto.drift_score as number,
          xp: updateMatchHistoryDto.xp as number,
        });
      }

      //<========== Add all other players as recent players who has not finished the race till now ==========>
      // console.log('Updating the user recent players...');
      const players = await this.matchPlayerDataRepo.findByMatchId(
        findMatch.data.id,
      );

      if (players && players.length > 0) {
        const otherPlayers = players.filter(
          (ply) => String(ply.user_id) !== user_id,
        );

        if (otherPlayers.length >= 1) {
          await Promise.all(
            otherPlayers.map(async (pl) => {
              await this.recentPlayerService.create(user_id, {
                recent_player_id: String(pl.user_id),
                recent_activity: RecentActivityType.MATCH,
                meta_data: {
                  match_id: findMatch.data.id,
                },
              });
            }),
          );
        }
      }

      return await this.updateById(findPlayer.id, updateMatchHistoryDto);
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
      await this.redisService.del(`matchPlayersData:${id}`);

      await this.redisService.del(
        `matchPlayersData:match:${findPlayerData.data.match_id}:${findPlayerData.data.user_id}`,
      );

      await this.redisService.del(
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

  async deleteByUserId(user_id: string) {
    try {
      const findPlayerData = await this.findAllByUserId(user_id);

      await Promise.all(
        findPlayerData.map(async (match) => {
          await this.deleteById(match.id);
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedPlayerData() {
    const findAll = await this.matchPlayerDataRepo.findAll();

    await Promise.all(
      findAll.map(async (mtc) => {
        await this.updateById(mtc.id, {
          finish_time_ms: Math.floor(Math.random() * 1000),
        });
      }),
    );

    return { ok: true };
  }
}
