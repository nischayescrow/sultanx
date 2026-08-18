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
        settled: false,
        settledAt: null,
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

  //  * Option A settlement:
  //  * Phase A — await match-player write only
  //  * Phase B — await parallel progression (achievements, wallet/level, leaderboard)
  //  * Phase C — background recent-players
  //  * Response: { status, userAchieved, levelPopUp }
  //  */
  async addPlayerMatchData(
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

      // ==================================================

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
        const findUser = await this.userService.findByIdFullDoc(userId);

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
