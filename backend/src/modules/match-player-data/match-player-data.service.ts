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
  FindByUserGameMode,
  FindByUserRoomType,
  MatchDataHistoryGameMode,
  MatchPlayerData,
  MatchPlayerDataDocument,
  UserStateGameMode,
  UserStateGameModes,
  UserStateSeasons,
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
  FindByUserMatchPlyDataResDoc,
  MatchDataPayloadType,
  UserMatchStatsResponse,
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
import { UpdateUserDto } from '../user/dto/create-user.dto';
import { ScoreConfigService } from '../score-config/score-config.service';
import {
  MatchOutcome,
  ScoreBoardFlat,
} from '../score-config/types/score-config.types';
import { GenerateScoreBoardDto } from './dto/generate-scoreboard.dto';
import { ScoreCalculatorService } from '../score-config/score-calculator.service';

/** Modes that allow multiple unsettled→settled attempts under the same matchId. */
const MULTI_ATTEMPT_IDENTITIES = new Set(['FreeToPlay']);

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
    private readonly scoreConfigService: ScoreConfigService,
    private readonly scoreCalculatorService: ScoreCalculatorService,
  ) {}

  async countByUserId(userId: string): Promise<number> {
    return this.matchPlayerDataRepo.countByUserId(userId);
  }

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

  // async findByUserId(
  //   id: string,
  //   room_type: RoomType = RoomType.ONLINE_ROOM,
  //   game_mode: number = 0,
  //   limit: number = 50,
  //   page: number = 1,
  // ) {
  //   try {
  //     const [userLang, findGameMode] = await Promise.all([
  //       this.gameSettService.getUserLang(id),
  //       this.gameModeService.findByIdentity(
  //         MatchDataHistoryGameMode[game_mode],
  //         true,
  //       ),
  //     ]);

  //     const findMatchs = await this.matchPlayerDataRepo.findByUserId(
  //       id,
  //       room_type,
  //       String(findGameMode._id),
  //       limit,
  //       page,
  //     );

  //     // console.log('findMatchs: ', findMatchs);

  //     if (!findMatchs || !findMatchs.data || findMatchs.data.length <= 0) {
  //       return { data: [], total: 0, page, limit };
  //     }

  //     let data: UserMatchHistoryDocs[] = [];

  //     const results: (UserMatchHistoryDocs | null)[] = await Promise.all(
  //       findMatchs.data.map(async (mt) => {
  //         try {
  //           return {
  //             id: String(mt._id),
  //             match_id: String(mt.matchId),
  //             mode_name: this.localService.translate(
  //               findGameMode.name,
  //               userLang,
  //             ) as string,
  //             drift_score: mt.driftScore,
  //             xp: mt.xp,
  //             coins: mt.coins,
  //             play_time: ConvertSeconds(mt.finishTimeSec),
  //             createdAt: mt.createdAt as Date,
  //           };
  //         } catch (error) {
  //           console.log(error);
  //           if (error instanceof NotFoundException) {
  //             return null;
  //           }
  //           throw error;
  //         }
  //       }),
  //     );

  //     data.push(...results.filter((result) => result !== null));

  //     return {
  //       data,
  //       total: findMatchs.total,
  //       page,
  //       limit,
  //     };
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  async findByUserId(
    userId: string,
    room_type: FindByUserRoomType = FindByUserRoomType.ONLINE,
    game_mode: FindByUserGameMode = FindByUserGameMode.DRIFT_DUAL,
  ): Promise<{ data: FindByUserMatchPlyDataResDoc[] }> {
    try {
      const findGameMode = await this.gameModeService.findByIdentity(
        MatchDataHistoryGameMode[game_mode],
        true,
      );

      const findMatchs = await this.matchPlayerDataRepo.findByUserId(
        userId,
        room_type,
        String(findGameMode._id),
      );

      const data: FindByUserMatchPlyDataResDoc[] = findMatchs.map((doc) => ({
        id: String(doc.id),
        position:
          doc.position === 1 ? 'WIN' : `${doc.position}/${doc.total_players}`,
        drift_score: doc.drift_score,
        xp: doc.xp,
        longest_drift_time: doc.longest_drift_time,
        peak_drift_speed: doc.peak_drift_speed,
        createdAt: doc.createdAt,
      }));

      return {
        data,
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
  ): Promise<MatchPlayerDataDocument> {
    try {
      const findMatch = await this.matchHistoryService.findById(
        createMatchPlayerDataDto.match_id,
      );

      if (!findMatch) {
        console.log('Match do not found!', createMatchPlayerDataDto.match_id);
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
        activeDriftTimeSec: createMatchPlayerDataDto.active_drift_time_sec ?? 0,
        highestOneDriftScore:
          createMatchPlayerDataDto.highest_one_drift_score ?? 0,
        nitroUsage: createMatchPlayerDataDto.nitro_usage,
        crashes: createMatchPlayerDataDto.crashes,
        settled: false,
        settledAt: null,
      };

      const created = await this.matchPlayerDataRepo.create(
        removeUndefined(payload),
      );

      //remove data in redis
      await Promise.all([
        this.redisService.del(
          `matchPlayersData:match:${findMatch._id}:${userId}`,
        ),
        this.redisService.del(`matchScoreBoardData:match:${findMatch._id}`),
      ]);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updateMatchHistoryDto: Partial<MatchDataPayloadType>,
  ): Promise<{
    status: boolean;
    userAchieved: CompletedAchmDoc[] | undefined;
  }> {
    try {
      const [findPlayerData, updatedMatchData] = await Promise.all([
        this.findById(id),
        this.matchPlayerDataRepo.update(id, updateMatchHistoryDto),
      ]);

      if (!updatedMatchData)
        throw new InternalServerErrorException(
          'Error occured while updating Player Match Data!',
        );

      //remove data in redis
      const [userAchievement, _, __, ___] = await Promise.all([
        //<========== Updating the Achievements ==========>
        this.achmProgressService.updateAchievement(updatedMatchData),
        this.redisService.del(`matchPlayersData:${id}`),
        this.redisService.del(
          `matchPlayersData:match:${findPlayerData.matchId}:${findPlayerData.userId}`,
        ),
        this.redisService.del(
          `matchScoreBoardData:match:${findPlayerData.matchId}`,
        ),
      ]);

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

  /**
   * Ensure a join stub exists for the match.
   * FreeToPlay/Training: always a new unsettled row (multi-round in same room).
   * DriftDual/Eliminate (+ others): reuse unsettled row; after settle do not create another.
   */
  async ensureJoinPlayerRow(
    userId: string,
    stub: CreateMatchPlayerDataDto,
    gameModeIdentity: string,
  ): Promise<{ created: boolean; playerDataId?: string; reused?: boolean }> {
    const matchId = stub.match_id;
    const multiAttempt = MULTI_ATTEMPT_IDENTITIES.has(gameModeIdentity);

    if (!multiAttempt) {
      const unsettled =
        await this.matchPlayerDataRepo.findLatestUnsettledByUserAndMatch(
          userId,
          matchId,
          { _id: 1, settled: 1 },
        );

      if (unsettled) {
        return {
          created: false,
          reused: true,
          playerDataId: String(unsettled._id),
        };
      }

      const latest = await this.matchPlayerDataRepo.findLatestByUserAndMatch(
        userId,
        matchId,
        { _id: 1, settled: 1 },
      );

      // Already settled competitive match — do not open a second row for same matchId
      if (latest?.settled) {
        return {
          created: false,
          reused: false,
          playerDataId: String(latest._id),
        };
      }
    }

    const created = await this.create(userId, stub);
    return {
      created: true,
      playerDataId: String(created._id ?? created.id),
    };
  }

  async savePlayerMatchData(
    userId: string,
    updateMatchHistoryDto: UpdateMatchPlayerDataDto,
  ) {
    try {
      if (!updateMatchHistoryDto.match_id) {
        throw new BadRequestException('Match id required!');
      }

      const [findMatch, findUser] = await Promise.all([
        this.matchHistoryService.findById(updateMatchHistoryDto.match_id),
        this.userService.findById(userId),
      ]);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      if (findUser.data.live_status === UserLiveStatus.IN_GAME) {
        await this.userService.updateById(userId, {
          liveStatus: UserLiveStatus.ONLINE,
        });
      }

      const matchId = String(findMatch._id);

      // Prefer latest unsettled attempt (FreeToPlay multi-round); else latest row
      let playerRow =
        await this.matchPlayerDataRepo.findLatestUnsettledByUserAndMatch(
          userId,
          matchId,
        );

      if (!playerRow) {
        playerRow = await this.matchPlayerDataRepo.findLatestByUserAndMatch(
          userId,
          matchId,
        );
      }

      if (!playerRow) {
        throw new NotFoundException(
          'Match player data not found — join match before settling!',
        );
      }

      // Idempotent: already settled
      if (playerRow.settled) {
        return {
          status: true,
          already_settled: true,
          // match_player_data_id: String(playerRow._id),
        };
      }

      let payload: Partial<MatchDataPayloadType> = {
        userId: userId,
        matchId: updateMatchHistoryDto.match_id,
        roomType: updateMatchHistoryDto.room_type,
        isPrivateRoom: updateMatchHistoryDto.isPrivateRoom,
        isMaster: updateMatchHistoryDto.is_master,
        carId: updateMatchHistoryDto.car_id,
        position: updateMatchHistoryDto.position,
        stayTop2: updateMatchHistoryDto.stayTop2,
        photoSnaps: updateMatchHistoryDto.photoSnaps,
        microChlWon: updateMatchHistoryDto.microChlWon,
        finished: updateMatchHistoryDto.finished,
        finishTimeSec: updateMatchHistoryDto.finish_time_ms,
        dnfReason: updateMatchHistoryDto.dnf_reason,
        xp: updateMatchHistoryDto.xp,
        coins: updateMatchHistoryDto.coins,
        driftScore: updateMatchHistoryDto.drift_score,
        topSpeed: updateMatchHistoryDto.top_speed,
        activeDriftTimeSec: updateMatchHistoryDto.active_drift_time_sec,
        highestOneDriftScore: updateMatchHistoryDto.highest_one_drift_score,
        nitroUsage: updateMatchHistoryDto.nitro_usage,
        crashes: updateMatchHistoryDto.crashes,
      };

      payload = removeUndefined(payload);
      // Never trust client settled flags in payload
      if (Object.hasOwn(payload, 'settled'))
        delete (payload as { settled?: boolean }).settled;

      // let userAchieved: CompletedAchmDoc[] | undefined;

      // if (!findMatchDataDocId) {
      //   const created = await this.create(
      //     userId,
      //     payload as CreateMatchPlayerDataDto,
      //   );
      //   const userAchievement =
      //     await this.achmProgressService.updateAchievement(created);
      //   userAchieved =
      //     userAchievement.userAchieved.length > 0
      //       ? userAchievement.userAchieved
      //       : undefined;
      // } else {
      //   const updated = await this.updateById(
      //     String(findMatchDataDocId._id),
      //     payload,
      //   );
      //   userAchieved = updated.userAchieved;
      // }

      // Never trust client settledAt flags in payload
      if (Object.hasOwn(payload, 'settledAt')) {
        delete (payload as { settledAt?: Date }).settledAt;
      }

      const claimed = await this.matchPlayerDataRepo.claimSettle(
        String(playerRow._id),
        payload,
      );

      if (!claimed) {
        return {
          status: true,
          already_settled: true,
          // match_player_data_id: String(playerRow._id),
        };
      }

      // Side-effects only for the request that won claim
      const achievementsResult =
        await this.achmProgressService.updateAchievement(claimed);

      if (
        (payload.xp && payload.xp > 0) ||
        (payload.coins && payload.coins > 0) ||
        (payload.driftScore && payload.driftScore > 0)
      ) {
        const userPayload: UpdateUserDto = {
          totalXp: payload.xp ? findUser.data.totalXp + payload.xp : undefined,
          totalCoins: payload.coins
            ? findUser.data.totalCoins + payload.coins
            : undefined,
          totalDriftScore: payload.driftScore
            ? findUser.data.totalDriftScore + payload.driftScore
            : undefined,
          liveStatus: UserLiveStatus.ONLINE,
        };

        await Promise.all([
          this.userService.updateById(userId, removeUndefined(userPayload)),
          payload.driftScore || payload.xp
            ? this.leaderboardService.updateUserLeaderBoards(userId, {
                gameMode: String(findMatch.gameMode),
                totalDriftScore: updateMatchHistoryDto.drift_score ?? 0,
                totalXp: updateMatchHistoryDto.xp ?? 0,
              })
            : Promise.resolve(),
        ]);
      }

      const players = await this.matchPlayerDataRepo.findByMatchId(matchId);
      if (players && players.length > 1) {
        await Promise.all(
          players.map(async (ply) => {
            if (String(ply.userId) !== userId) {
              await this.recentPlayerService.create(String(ply.userId), {
                recentPlayerId: userId,
                recentActivity: RecentActivityType.MATCH,
                metaData: {
                  match_id: matchId,
                },
              });
            }
          }),
        );
      }

      await Promise.all([
        this.redisService.del(`matchPlayersData:${String(playerRow._id)}`),
        this.redisService.del(`matchPlayersData:match:${matchId}:${userId}`),
        this.redisService.del(`matchScoreBoardData:match:${matchId}`),
      ]);

      return {
        status: true,
        already_settled: false,
        match_player_data_id: String(playerRow._id),
        userAchieved:
          achievementsResult.userAchieved?.length > 0
            ? achievementsResult.userAchieved
            : undefined,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findPlayerData = await this.findById(id, { userId: 1, matchId: 1 });

      await Promise.all([
        this.matchPlayerDataRepo.delete(id),
        this.redisService.del(`matchPlayersData:${id}`),
        this.redisService.del(
          `matchPlayersData:match:${findPlayerData.matchId}:${findPlayerData.userId}`,
        ),
        this.redisService.del(
          `matchScoreBoardData:match:${findPlayerData.matchId}`,
        ),
      ]);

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
      await this.matchPlayerDataRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedPlayerData() {
    const findAll = await this.matchPlayerDataRepo.findAll({ _id: 1 });

    await Promise.all(
      findAll.map((mtc) =>
        this.updateById(String(mtc._id), {
          finishTimeSec: Math.floor(Math.random() * 1000),
        }),
      ),
    );

    return { ok: true };
  }

  /**
   * Calc-only scoreboard preview. Does not credit XP/coins or change settle flow.
   * Level fields reflect pre-match user profile state.
   */
  async generateScoreBoard(
    userId: string,
    dto: GenerateScoreBoardDto,
  ): Promise<ScoreBoardFlat> {
    try {
      let gameModeId = dto.game_mode?.trim();

      if (dto.match_id) {
        const findMatch = await this.matchHistoryService.findById(
          dto.match_id.trim(),
        );
        gameModeId = String(findMatch.gameMode);
      }

      if (!gameModeId) {
        throw new BadRequestException(
          'match_id or game_mode (gameModes _id) is required',
        );
      }

      const [config, user] = await Promise.all([
        this.scoreConfigService.getActive(gameModeId),
        this.userService.findById(userId),
      ]);

      if (!config || !user || !user.data) {
        throw new NotFoundException('User or config do not found!');
      }

      console.log('config: ', config);

      const outcome: MatchOutcome | undefined =
        dto.position !== undefined
          ? dto.position === 1
            ? MatchOutcome.WIN
            : MatchOutcome.LOSS
          : undefined;

      const scored = await this.scoreCalculatorService.calculateMatchScore(
        {
          driftScore: dto.drift_score,
          longestDriftSec: dto.longest_drift_sec,
          peakSpeed: dto.peak_speed,
          playTimeSec: dto.play_time_sec ?? 0,
          outcome: outcome,
          winStreak: dto.win_streak,
          isFirstMatchOfDay: dto.is_first_match_of_day,
          isEarlyExit: dto.is_early_exit,
          challengesResults: dto.challenges_results,
        },
        config,
      );

      return {
        ...scored,
        level: user.data.level,
        current_xp: user.data.totalXp,
        level_target: user.data.level_target,
        currentBase_XP: user.data.currentBase_XP,
        xpFillImage_Percentage: user.data.xpFillImage_Percentage,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserMatchStats(
    userId: string,
    gameMode: UserStateGameMode = UserStateGameMode.DRIFT_DUAL,
    season: UserStateSeasons = UserStateSeasons.ALL,
  ): Promise<UserMatchStatsResponse> {
    try {
      let response: UserMatchStatsResponse = {
        totalMatches: 0,
        totalWins: 0,
        winRate: 0,
        maxGraphHeight: 0,
        placeDistribution: {},
      };

      const findGameMode = await this.gameModeService.findByIdentity(
        UserStateGameModes[gameMode] as string,
        true,
      );

      const findMatchStats = await this.matchPlayerDataRepo.findUserMatchStats(
        userId,
        String(findGameMode._id),
      );

      if (!findMatchStats || findMatchStats.length <= 0) {
        return response;
      }

      response.totalMatches = findMatchStats.length;
      response.totalWins = findMatchStats.filter(
        (stat) => stat.position === 1,
      ).length;

      response.winRate =
        Math.round((response.totalWins / response.totalMatches) * 10000) / 100;

      if (gameMode === UserStateGameMode.ELIMINATE) {
        findMatchStats.forEach((stat) => {
          response.placeDistribution[stat.position] =
            (response.placeDistribution[stat.position] || 0) + 1;
        });

        const maxCount = Math.max(...Object.values(response.placeDistribution));
        const baseHeight = Math.ceil(maxCount / 50) * 50;

        response.maxGraphHeight =
          maxCount >= baseHeight * 0.9 ? baseHeight + 50 : baseHeight;
      }

      return response;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
