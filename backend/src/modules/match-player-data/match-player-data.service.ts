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
import { LevelProgressPopUp } from '../level-progress/types/level-progress.type';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { UpdateUserDto } from '../user/dto/create-user.dto';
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

  async findByUserId(
    userId: string,
    room_type: FindByUserRoomType = FindByUserRoomType.ONLINE,
    game_mode: FindByUserGameMode = FindByUserGameMode.DRIFT_DUAL,
    playerId?: string,
  ): Promise<{ data: FindByUserMatchPlyDataResDoc[] }> {
    try {
      const findGameMode = await this.gameModeService.findByIdentity(
        MatchDataHistoryGameMode[game_mode],
        true,
      );

      if (playerId) {
        const findUser = await this.userService.existsByPlayerId(playerId);

        if (!findUser) {
          throw new NotFoundException('User not found');
        }

        userId = String(findUser._id);
      }

      // console.log('playerId: ', userId);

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
    opts?: { knownMatchId?: string },
  ): Promise<MatchPlayerDataDocument> {
    try {
      const matchIdForCache =
        opts?.knownMatchId ??
        String(
          (
            await this.matchHistoryService.findById(
              createMatchPlayerDataDto.match_id,
            )
          )._id,
        );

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
        longestDriftTime: createMatchPlayerDataDto.longest_drift_time ?? 0,
        nitroUsage: createMatchPlayerDataDto.nitro_usage,
        crashes: createMatchPlayerDataDto.crashes,
      };

      const created = await this.matchPlayerDataRepo.create(
        removeUndefined(payload),
      );

      //remove data in redis
      await Promise.all([
        this.redisService.del(
          `matchPlayersData:match:${matchIdForCache}:${userId}`,
        ),
        this.redisService.del(`matchScoreBoardData:match:${matchIdForCache}`),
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
   * Option A settlement:
   * Phase A — await match-player write only
   * Phase B — await parallel progression (achievements, wallet/level, leaderboard)
   * Phase C — background recent-players
   * Response: { status, userAchieved, levelPopUp }
   */
  async addPlayerMatchData(
    userId: string,
    updateMatchHistoryDto: UpdateMatchPlayerDataDto,
  ) {
    try {
      if (!updateMatchHistoryDto.match_id) {
        throw new BadRequestException('Match id required!');
      }

      const findMatch = await this.matchHistoryService.findById(
        updateMatchHistoryDto.match_id,
      );
      const matchId = String(findMatch._id);

      const payload = removeUndefined<Partial<MatchDataPayloadType>>({
        userId,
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
        longestDriftTime: updateMatchHistoryDto.longest_drift_time,
        nitroUsage: updateMatchHistoryDto.nitro_usage,
        crashes: updateMatchHistoryDto.crashes,
      });

      // ── Phase A: durable match write (must succeed first) ──────────────
      const savedMatchData = await this.saveMatchPlayerDataOnly(
        userId,
        matchId,
        updateMatchHistoryDto,
        payload,
      );

      const hasRewards =
        (payload.xp != null && payload.xp > 0) ||
        (payload.coins != null && payload.coins > 0) ||
        (payload.driftScore != null && payload.driftScore > 0);

      // ── Phase B: progression fan-out (parallel) ────────────────────────
      const [userAchievement, levelPopUp] = await Promise.all([
        this.achmProgressService.updateAchievement(savedMatchData),
        hasRewards
          ? this.applyMatchUserRewards(userId, payload)
          : Promise.resolve(undefined),
        hasRewards && (payload.driftScore || payload.xp)
          ? this.leaderboardService.updateUserLeaderBoards(userId, {
              gameMode: String(findMatch.gameMode),
              totalDriftScore: updateMatchHistoryDto.drift_score ?? 0,
              totalXp: updateMatchHistoryDto.xp ?? 0,
            })
          : Promise.resolve(),
      ]);

      // ── Phase C: best-effort social (non-blocking) ──────────────────────
      void this.linkRecentPlayersAfterMatch(userId, matchId).catch((err) =>
        console.error('linkRecentPlayersAfterMatch failed', err),
      );

      return {
        status: true,
        userAchieved:
          userAchievement.userAchieved.length > 0
            ? userAchievement.userAchieved
            : undefined,
        levelPopUp,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Phase A helper: create/update match-player row only (no progression). */
  private async saveMatchPlayerDataOnly(
    userId: string,
    matchId: string,
    updateMatchHistoryDto: UpdateMatchPlayerDataDto,
    payload: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument> {
    const existing = await this.matchPlayerDataRepo.findByUserIdAndMatchId(
      userId,
      matchId,
      { _id: 1 },
    );

    if (!existing) {
      return this.create(
        userId,
        {
          match_id: updateMatchHistoryDto.match_id!,
          room_type: updateMatchHistoryDto.room_type,
          isPrivateRoom: updateMatchHistoryDto.isPrivateRoom,
          is_master: updateMatchHistoryDto.is_master ?? false,
          car_id: updateMatchHistoryDto.car_id,
          position: updateMatchHistoryDto.position ?? 0,
          stayTop2: updateMatchHistoryDto.stayTop2,
          photoSnaps: updateMatchHistoryDto.photoSnaps,
          microChlWon: updateMatchHistoryDto.microChlWon,
          finished: updateMatchHistoryDto.finished ?? false,
          finish_time_ms: updateMatchHistoryDto.finish_time_ms ?? 0,
          dnf_reason: updateMatchHistoryDto.dnf_reason,
          xp: updateMatchHistoryDto.xp ?? 0,
          coins: updateMatchHistoryDto.coins ?? 0,
          drift_score: updateMatchHistoryDto.drift_score ?? 0,
          top_speed: updateMatchHistoryDto.top_speed ?? 0,
          longest_drift_time: updateMatchHistoryDto.longest_drift_time,
          nitro_usage: updateMatchHistoryDto.nitro_usage ?? 0,
          crashes: updateMatchHistoryDto.crashes ?? 0,
        },
        { knownMatchId: matchId },
      );
    }

    const [findPlayerData, updatedMatchData] = await Promise.all([
      this.findById(String(existing._id)),
      this.matchPlayerDataRepo.update(String(existing._id), payload),
    ]);

    if (!updatedMatchData) {
      throw new InternalServerErrorException(
        'Error occured while updating Player Match Data!',
      );
    }

    await Promise.all([
      this.redisService.del(`matchPlayersData:${String(existing._id)}`),
      this.redisService.del(
        `matchPlayersData:match:${findPlayerData.matchId}:${findPlayerData.userId}`,
      ),
      this.redisService.del(
        `matchScoreBoardData:match:${findPlayerData.matchId}`,
      ),
    ]);

    return updatedMatchData as MatchPlayerDataDocument;
  }

  /**
   * Phase B helper: wallet + live status.
   * Level progress runs inside userService.updateById when totalXp is set.
   * Returns getUserLevelPopUp-shaped payload only when this match caused a level-up.
   */
  private async applyMatchUserRewards(
    userId: string,
    payload: Partial<MatchDataPayloadType>,
  ): Promise<Partial<LevelProgressPopUp> | undefined> {
    const findUser = await this.userService.findByIdFullDoc(userId);

    const userPayload: UpdateUserDto = {
      totalXp: payload.xp ? findUser.totalXp + payload.xp : undefined,
      totalCoins: payload.coins
        ? findUser.totalCoins + payload.coins
        : undefined,
      totalDriftScore: payload.driftScore
        ? findUser.totalDriftScore + payload.driftScore
        : undefined,
      liveStatus: UserLiveStatus.ONLINE,
    };

    const levelPopUpOut: { data?: Partial<LevelProgressPopUp> } = {};
    await this.userService.updateById(
      userId,
      removeUndefined(userPayload),
      levelPopUpOut,
    );

    return levelPopUpOut.data;
  }

  /*
  // ── Previous addPlayerMatchData (kept for reference) ───────────────────
  async addPlayerMatchData(
    userId: string,
    updateMatchHistoryDto: UpdateMatchPlayerDataDto,
  ) {
    try {
      if (!updateMatchHistoryDto.match_id) {
        throw new BadRequestException('Match id required!');
      }

      const findMatch = await this.matchHistoryService.findById(
        updateMatchHistoryDto.match_id,
      );
      const matchId = String(findMatch._id);

      // <==================== Update match data document ===================>
      const findMatchDataDocId =
        await this.matchPlayerDataRepo.findByUserIdAndMatchId(userId, matchId, {
          _id: 1,
        });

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
        longestDriftTime: updateMatchHistoryDto.longest_drift_time,
        nitroUsage: updateMatchHistoryDto.nitro_usage,
        crashes: updateMatchHistoryDto.crashes,
      };

      payload = removeUndefined(payload);

      let userAchieved: CompletedAchmDoc[] | undefined;

      if (!findMatchDataDocId) {
        const created = await this.create(
          userId,
          {
            match_id: updateMatchHistoryDto.match_id,
            room_type: updateMatchHistoryDto.room_type,
            isPrivateRoom: updateMatchHistoryDto.isPrivateRoom,
            is_master: updateMatchHistoryDto.is_master ?? false,
            car_id: updateMatchHistoryDto.car_id,
            position: updateMatchHistoryDto.position ?? 0,
            stayTop2: updateMatchHistoryDto.stayTop2,
            photoSnaps: updateMatchHistoryDto.photoSnaps,
            microChlWon: updateMatchHistoryDto.microChlWon,
            finished: updateMatchHistoryDto.finished ?? false,
            finish_time_ms: updateMatchHistoryDto.finish_time_ms ?? 0,
            dnf_reason: updateMatchHistoryDto.dnf_reason,
            xp: updateMatchHistoryDto.xp ?? 0,
            coins: updateMatchHistoryDto.coins ?? 0,
            drift_score: updateMatchHistoryDto.drift_score ?? 0,
            top_speed: updateMatchHistoryDto.top_speed ?? 0,
            longest_drift_time: updateMatchHistoryDto.longest_drift_time,
            nitro_usage: updateMatchHistoryDto.nitro_usage ?? 0,
            crashes: updateMatchHistoryDto.crashes ?? 0,
          },
          { knownMatchId: matchId },
        );

        const userAchievement =
          await this.achmProgressService.updateAchievement(created);
        userAchieved =
          userAchievement.userAchieved.length > 0
            ? userAchievement.userAchieved
            : undefined;
      } else {
        const updated = await this.updateById(
          String(findMatchDataDocId._id),
          payload,
        );
        userAchieved = updated.userAchieved;
      }

      //<==================== Update user profile ====================>
      if (
        (payload.xp && payload.xp > 0) ||
        (payload.coins && payload.coins > 0) ||
        (payload.driftScore && payload.driftScore > 0)
      ) {
        const findUser = await this.userService.findByIdFullDoc(userId);

        const userPayload: UpdateUserDto = {
          totalXp: payload.xp ? findUser.totalXp + payload.xp : undefined,
          totalCoins: payload.coins
            ? findUser.totalCoins + payload.coins
            : undefined,
          totalDriftScore: payload.driftScore
            ? findUser.totalDriftScore + payload.driftScore
            : undefined,
          liveStatus: UserLiveStatus.ONLINE,
        };

        await Promise.all([
          this.userService.updateById(userId, removeUndefined(userPayload)),
          //<==================== Update leaderboards ====================>
          payload.driftScore || payload.xp
            ? this.leaderboardService.updateUserLeaderBoards(userId, {
                gameMode: String(findMatch.gameMode),
                totalDriftScore: updateMatchHistoryDto.drift_score ?? 0,
                totalXp: updateMatchHistoryDto.xp ?? 0,
              })
            : Promise.resolve(),
        ]);
      }

      // <==================== Link recent players after match ===================>
      void this.linkRecentPlayersAfterMatch(userId, matchId).catch((err) =>
        console.error('linkRecentPlayersAfterMatch failed', err),
      );

      return { status: true, userAchieved };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
  */

  private async linkRecentPlayersAfterMatch(
    userId: string,
    matchId: string,
  ): Promise<void> {
    const players = await this.matchPlayerDataRepo.findByMatchId(matchId);
    if (!players || players.length <= 1) return;

    await Promise.all(
      players.map(async (ply) => {
        if (String(ply.userId) === userId) return;
        await this.recentPlayerService.create(String(ply.userId), {
          recentPlayerId: userId,
          recentActivity: RecentActivityType.MATCH,
          metaData: { match_id: matchId },
        });
      }),
    );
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

  async getUserMatchStats(
    userId: string,
    gameMode: UserStateGameMode = UserStateGameMode.DRIFT_DUAL,
    season: UserStateSeasons = UserStateSeasons.ALL,
    playerId?: string,
  ): Promise<UserMatchStatsResponse> {
    try {
      let response: UserMatchStatsResponse = {
        totalMatches: 0,
        totalWins: 0,
        winRate: 0,
        maxGraphHeight: 10,
        placeDistribution: {},
      };

      const findGameMode = await this.gameModeService.findByIdentity(
        UserStateGameModes[gameMode] as string,
        true,
      );

      if (playerId) {
        const findUser = await this.userService.existsByPlayerId(playerId);

        if (!findUser) {
          throw new NotFoundException('User not found');
        }

        userId = String(findUser._id);
      }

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

        const counts = Object.values(response.placeDistribution);
        const maxCount = counts.length ? Math.max(...counts) : 0;
        let height = 10;

        while (maxCount >= height * 0.8) {
          if (height <= 10) height = 20;
          else if (height <= 20) height = 40;
          else height += 50;
        }

        response.maxGraphHeight = height;
      }

      return response;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
