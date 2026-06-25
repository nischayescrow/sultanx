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
import {
  MatchDataHistoryGameMode,
  MatchPlayerData,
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
  MatchDataPayloadType,
  UserMatchHistoryDocs,
} from './types/match-player-data.types';
import { ConvertSeconds, removeUndefined } from '@/utils/helperFunctions';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { CompletedAchmDoc } from '../achievement-progress/types/achievement-progress.type';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';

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

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `matchPlayersData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<MatchPlayerData> =
            JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findPlayer = await this.matchPlayerDataRepo.findById(
        id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`matchPlayersData:${id}`, findPlayer);
      }

      return findPlayer;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAllByUserId(
    user_id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    try {
      const findMatchs = await this.matchPlayerDataRepo.findByUserIdAll(
        user_id,
        projection,
      );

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
      const userLang = await this.gameSettService.getUserLang(id);

      const findGameMode = await this.gameModeService.findByIdentity(
        MatchDataHistoryGameMode[game_mode],
      );

      const findMatchs = await this.matchPlayerDataRepo.findByUserId(
        id,
        room_type,
        String(findGameMode._id),
        limit,
        page,
      );

      if (!findMatchs || !findMatchs.data || findMatchs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      let data: UserMatchHistoryDocs[] = [];

      const results: (UserMatchHistoryDocs | null)[] = await Promise.all(
        findMatchs.data.map(async (mt) => {
          try {
            return {
              id: String(mt._id),
              match_id: String(mt.matchId),
              mode_name: (await this.localService.translate(
                findGameMode.name,
                userLang,
              )) as string,
              drift_score: mt.driftScore,
              xp: mt.xp,
              coins: mt.coins,
              play_time: ConvertSeconds(mt.finishTimeSec),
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
    userId: string,
    gameMode: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    try {
      const findMatchs = await this.matchPlayerDataRepo.findByUserIdAndModeId(
        userId,
        gameMode,
        projection,
      );

      return findMatchs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByMatchId(
    match_id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `matchPlayersData:match:${match_id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<MatchPlayerData>[] =
            JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findPlayers = await this.matchPlayerDataRepo.findByMatchId(
        match_id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `matchPlayersData:match:${match_id}`,
          findPlayers,
        );
      }

      return findPlayers;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(
    userId: string,
    createMatchPlayerDataDto: CreateMatchPlayerDataDto,
  ) {
    // console.log(`Player data received:${userId}: `, createMatchPlayerDataDto);

    try {
      const findMatch = await this.matchHistoryService.findById(
        createMatchPlayerDataDto.match_id,
      );

      if (!findMatch) {
        throw new NotFoundException('Match do not found!');
      }

      const payload: Partial<MatchDataPayloadType> = {
        userId,
        matchId: createMatchPlayerDataDto.match_id,
        roomType: createMatchPlayerDataDto.room_type,
        isPrivateRoom: createMatchPlayerDataDto.isPrivateRoom,
        isMaster: createMatchPlayerDataDto.is_master,
        carId: createMatchPlayerDataDto.car_id,
        position: createMatchPlayerDataDto.position,
        stayTop2: createMatchPlayerDataDto.stayTop2,
        photoSnaps: createMatchPlayerDataDto.photoSnaps,
        microChlWon: createMatchPlayerDataDto.microChlWon,
        finished: createMatchPlayerDataDto.finished,
        finishTimeSec: createMatchPlayerDataDto.finish_time_ms,
        dnfReason: createMatchPlayerDataDto.dnf_reason,
        xp: createMatchPlayerDataDto.xp,
        coins: createMatchPlayerDataDto.coins,
        driftScore: createMatchPlayerDataDto.drift_score,
        topSpeed: createMatchPlayerDataDto.top_speed,
        nitroUsage: createMatchPlayerDataDto.nitro_usage,
        crashes: createMatchPlayerDataDto.crashes,
      };

      await this.matchPlayerDataRepo.create(removeUndefined(payload));

      //remove data in redis
      await this.redisService.del(
        `matchPlayersData:match:${findMatch._id}:${userId}`,
      );

      await this.redisService.del(`matchScoreBoardData:match:${findMatch._id}`);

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
        `matchPlayersData:match:${findPlayerData.matchId}:${findPlayerData.userId}`,
      );

      await this.redisService.del(
        `matchScoreBoardData:match:${findPlayerData.matchId}`,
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
    userId: string,
    updateMatchHistoryDto: UpdateMatchPlayerDataDto,
  ) {
    try {
      // console.log('updateMatchHistoryDto: ', updateMatchHistoryDto);

      //<========== Update user live_status ==========>
      await this.userService.updateById(userId, {
        live_status: UserLiveStatus.ONLINE,
      });

      const findUser = await this.userService.findById(userId, true);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      if (!updateMatchHistoryDto.match_id) {
        throw new BadRequestException('Match id required!');
      }

      const findMatch = await this.matchHistoryService.findById(
        updateMatchHistoryDto.match_id,
        { _id: 1, gameMode: 1 },
      );

      const findPlayer = await this.matchPlayerDataRepo.findByUserIdAndMatchId(
        userId,
        updateMatchHistoryDto.match_id,
      );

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
        await this.userService.updateById(userId, {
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
        await this.leaderboardService.updateUserLeaderBoards(userId, {
          gameMode: String(findMatch.gameMode),
          totalDriftScore: updateMatchHistoryDto.drift_score ?? 0,
          totalXp: updateMatchHistoryDto.xp ?? 0,
        });
      }

      //<========== Add all other players as recent players who has not finished the race till now ==========>
      // console.log('Updating the user recent players...');
      const players = await this.matchPlayerDataRepo.findByMatchId(
        String(findMatch._id),
      );

      if (players && players.length > 0) {
        const otherPlayers = players.filter(
          (ply) => String(ply.userId) !== userId,
        );

        if (otherPlayers.length >= 1) {
          await Promise.all(
            otherPlayers.map(async (pl) => {
              await this.recentPlayerService.create(userId, {
                recent_player_id: String(pl.userId),
                recent_activity: RecentActivityType.MATCH,
                meta_data: {
                  match_id: findMatch._id,
                },
              });
            }),
          );
        }
      }

      return await this.updateById(
        String(findPlayer._id),
        updateMatchHistoryDto,
      );
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findPlayerData = await this.findById(id, { userId: 1, matchId: 1 });

      // console.log('UpdateId: ', id);

      await this.matchPlayerDataRepo.delete(id);

      //remove data in redis
      await this.redisService.del(`matchPlayersData:${id}`);

      await this.redisService.del(
        `matchPlayersData:match:${findPlayerData.matchId}:${findPlayerData.userId}`,
      );

      await this.redisService.del(
        `matchScoreBoardData:match:${findPlayerData.matchId}`,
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
      const findPlayerData = await this.matchPlayerDataRepo.findByUserIdAll(
        user_id,
        { _id: 1 },
      );

      if (!findPlayerData || findPlayerData.length < 1) {
        return { status: true };
      }

      await Promise.all(
        findPlayerData.map(async (match) => {
          await this.deleteById(String(match._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedPlayerData() {
    const findAll = await this.matchPlayerDataRepo.findAll({ _id: 1 });

    await Promise.all(
      findAll.map(async (mtc) => {
        await this.updateById(String(mtc._id), {
          finish_time_ms: Math.floor(Math.random() * 1000),
        });
      }),
    );

    return { ok: true };
  }
}
