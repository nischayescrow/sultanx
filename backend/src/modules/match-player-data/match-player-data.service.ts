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
import { CreateMatchPlayerDataDto } from './dto/create-match-player-data.dto';
import { SavePlayerMatchDataDto } from './dto/save-player-match-data.dto';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { MatchHistoryService } from '../match-history/match-history.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { RecentActivityType } from '../recent-player/schemas/recent-player.schema';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import {
  FindByUserMatchPlyDataResDoc,
  MatchDataPayloadType,
  MatchScoreboardPlayerDoc,
  MatchScoreboardStatus,
  UserMatchStatsResponse,
  ValidatePlayersBoardDataRes,
} from './types/match-player-data.types';
import { removeUndefined } from '@/utils/helperFunctions';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { CompletedAchmDoc } from '../achievement-progress/types/achievement-progress.type';
import { LevelProgressPopUp } from '../level-progress/types/level-progress.type';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { ScoreConfigService } from '../score-config/score-config.service';
import {
  MatchOutcome,
  ScoreBoardFlat,
  ScoreBoardLabels,
  ScoreboardLevelSnapshot,
  ScoreCalcInput,
  ScoreConfigConstants,
} from '../score-config/types/score-config.types';
import {
  ScoreCalcResult,
  ScoreCalculatorService,
  clampScoreBoardInputs,
} from '../score-config/score-calculator.service';
import { RankMatchSettleService } from '../player-rank-state/rank-match-settle.service';
import { reachedFinal3FromPosition } from '../player-rank-state/rank-match-evidence';
import { effectiveBoardRankXpDelta } from '../player-rank-state/rank-progression.engine';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { ScoreBoardLabelCopy } from '../score-config/schemas/score-config.schema';
import { DEFAULT_SCOREBOARD_LABELS } from '../score-config/defaults/default-scoreboard-labels';
import { LocalizedText } from '../localization/schema/localizedText.schema';
import {
  PlayerBoardDataDto,
  ValidatePlayersBoardDataDto,
} from './dto/save-player-baord-data.dto';
import { ChallengeResultDto } from './dto/generate-scoreboard.dto';
import { PlayerBoardDataRes } from './types/match-player-data.types';
import { MissionEvaluatorService } from '../mission/mission-evaluator.service';

/** Modes that allow multiple unsettled→settled attempts under the same matchId. */
const MULTI_ATTEMPT_IDENTITIES = new Set(['FreeToPlay']);

/** In-match lobby score board is only shown for competitive ranked modes. */
const LOBBY_SCORE_BOARD_IDENTITIES = new Set(['DriftDual', 'Eliminate']);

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
    @Inject(forwardRef(() => RankMatchSettleService))
    private readonly rankMatchSettleService: RankMatchSettleService,
    private readonly missionEvaluatorService: MissionEvaluatorService,
  ) {}

  /** Count settled/unsettled player rows owned by the user (account deletion, limits). */
  async countByUserId(userId: string): Promise<number> {
    return this.matchPlayerDataRepo.countByUserId(userId);
  }

  /** True when the user has a match-player-data row for this match. */
  async wasUserInMatch(userId: string, matchId: string): Promise<boolean> {
    const row = await this.matchPlayerDataRepo.findLatestByUserAndMatch(
      userId,
      matchId,
      { _id: 1 },
    );
    return !!row;
  }

  /** Single player row by id with Redis cache on full reads. */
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

  /** All match-player rows for a user, newest first. */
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

  /** Client match history list with WIN/LOSS labels derived from mode and placement. */
  async findByUserId(
    userId: string,
    room_type: FindByUserRoomType = FindByUserRoomType.ONLINE,
    game_mode: FindByUserGameMode = FindByUserGameMode.DRIFT_DUAL,
    playerId?: string,
  ): Promise<{ data: FindByUserMatchPlyDataResDoc[] }> {
    try {
      const callerUserId = userId;

      const [findGameMode, userLang] = await Promise.all([
        this.gameModeService.findByIdentity(
          MatchDataHistoryGameMode[game_mode],
          true,
        ),
        this.gameSettService.getUserLang(callerUserId),
      ]);

      if (playerId) {
        const findUser = await this.userService.existsByPlayerId(playerId);

        if (!findUser) {
          throw new NotFoundException('User not found');
        }

        userId = String(findUser._id);
      }

      const findMatchs = await this.matchPlayerDataRepo.findByUserId(
        userId,
        room_type,
        String(findGameMode._id),
      );

      const winLabel = this.localizeMatchResult(MatchOutcome.WIN, userLang);
      const lossLabel = this.localizeMatchResult(MatchOutcome.LOSS, userLang);

      const data: FindByUserMatchPlyDataResDoc[] = findMatchs.map((doc) => ({
        id: String(doc.id),
        match_id: String(doc.match_id),
        position:
          (doc.dnf_reason ?? 0) > 0
            ? lossLabel
            : game_mode === FindByUserGameMode.DRIFT_DUAL
              ? doc.position === 1
                ? winLabel
                : lossLabel
              : doc.position === 1
                ? winLabel
                : `${doc.position}/${findGameMode.players}`,
        drift_score: doc.drift_score,
        xp: doc.rankXP ?? 0,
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

  /**
   * History → scoreboard drill-down from match-history lobby snapshot.
   * Positions assigned by drift_score desc, then peak_drift_speed desc (1-based).
   * Status is set only for the subject playerId (query `playerId`, else caller).
   */
  /**
   * Lobby scoreboard from match-history snapshot.
   * Subject row `status` is localized WIN/LOSS/ELIMINATED for the caller's language
   * (same i18n keys as savePlayerMatchData.match_result).
   */
  async getMatchScoreboard(
    userId: string,
    matchId: string,
    playerId?: string,
  ): Promise<{ data: MatchScoreboardPlayerDoc[] }> {
    try {
      const match = await this.matchHistoryService.findById(matchId, {
        scoreboard: 1,
        gameMode: 1,
      });

      const snapshot = Array.isArray(match.scoreboard) ? match.scoreboard : [];
      if (!snapshot.length) {
        return { data: [] };
      }

      const sorted = [...snapshot].sort((a, b) => {
        const dp = (b.drift_score ?? 0) - (a.drift_score ?? 0);
        if (dp !== 0) return dp;
        return (b.peak_drift_speed ?? 0) - (a.peak_drift_speed ?? 0);
      });

      const subjectPlayerIdQuery = playerId?.trim() ?? '';
      let subjectMongoId = userId;
      let subjectPlayerId = '';

      if (subjectPlayerIdQuery) {
        const findUser =
          await this.userService.existsByPlayerId(subjectPlayerIdQuery);
        if (!findUser) {
          throw new NotFoundException('User do not found!');
        }
        subjectMongoId = String(findUser._id);
        subjectPlayerId = subjectPlayerIdQuery;
      } else {
        const callerUser = await this.userService.findById(userId);
        subjectPlayerId = String(callerUser?.data?.id ?? '').trim();
      }

      const [subjectRow, gameModeIdentity, userLang] = await Promise.all([
        this.matchPlayerDataRepo.findLatestByUserAndMatch(
          subjectMongoId,
          matchId,
          { dnfReason: 1 },
        ),
        this.resolveGameModeIdentityForSettle(String(match.gameMode)),
        this.gameSettService.getUserLang(userId),
      ]);

      const subjectDnf = Number(
        (subjectRow as { dnfReason?: number } | null)?.dnfReason ?? 0,
      );

      const data: MatchScoreboardPlayerDoc[] = sorted.map((row, index) => {
        const position = index + 1;
        const rowPlayerId = String(row.playerId ?? '');
        const isSubject =
          subjectPlayerId.length > 0 &&
          rowPlayerId !== 'AI' &&
          rowPlayerId === subjectPlayerId;

        return {
          position,
          playerId: rowPlayerId,
          first_name: String(row.player_name ?? ''),
          equipped_avatar: row.equipped_avatar ?? 0,
          equipped_avatarFrame: row.equipped_avatarFrame ?? 0,
          longest_drift_time: row.longest_drift_time ?? 0,
          peak_drift_speed: row.peak_drift_speed ?? 0,
          drift_score: row.drift_score ?? 0,
          status: isSubject
            ? this.localizeMatchScoreboardStatus(
                this.resolveMatchScoreboardStatus(
                  subjectDnf,
                  position,
                  gameModeIdentity,
                ),
                userLang,
              )
            : '',
        };
      });

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Map DNF and placement to scoreboard status for DriftDual vs Eliminate. */
  private resolveMatchScoreboardStatus(
    dnfReason: number,
    position: number,
    gameModeIdentity?: string | null,
  ): MatchScoreboardStatus {
    if (gameModeIdentity === 'DriftDual') {
      if (dnfReason > 0) return 'LOSS';
      return position === 1 ? 'WIN' : 'LOSS';
    }

    // Eliminate (and any other lobby mode using this board)
    if (dnfReason > 0) return 'LOSS';
    if (position === 1) return 'WIN';
    return 'ELIMINATED';
  }

  /** Localize scoreboard status tokens with the same keys as settle match_result. */
  private localizeMatchScoreboardStatus(
    status: MatchScoreboardStatus,
    lang: Language,
  ): string {
    if (!status) return '';
    if (status === 'ELIMINATED') {
      return this.localService.translateByI18('common.MATCH_ELIMINATED', lang);
    }
    return this.localizeMatchResult(status, lang);
  }
  /** Player rows for one user filtered to a game mode via match-history join. */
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

  /** All participants in a match; cached as a list when no projection. */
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

  /** Insert join/settle row and invalidate per-match Redis keys. */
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

      const payload = this.buildJoinStubPayload(
        userId,
        createMatchPlayerDataDto,
      );

      const created = await this.matchPlayerDataRepo.create(
        removeUndefined(payload),
      );

      await this.invalidateJoinCaches(matchIdForCache, userId);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Build the unsettled join-stub payload shared by create + competitive upsert. */
  private buildJoinStubPayload(
    userId: string,
    dto: CreateMatchPlayerDataDto,
  ): Partial<MatchDataPayloadType> {
    return {
      userId,
      matchId: dto.match_id,
      roomType: dto.room_type,
      isPrivateRoom: dto.isPrivateRoom,
      position: dto.position,
      stayTop2: dto.stayTop2,
      photoSnaps: dto.photoSnaps,
      microChlWon: dto.microChlWon ?? [],
      finishTimeSec: dto.finish_time_ms,
      dnfReason: dto.dnf_reason,
      xp: dto.xp,
      coins: dto.coins,
      rankXP: 0,
      driftScore: dto.drift_score,
      topSpeed: dto.top_speed,
      longestDriftTime: dto.longest_drift_time ?? 0,
      highestSingleDriftScore: dto.highest_single_drift_score ?? 0,
      reachedFinal3: reachedFinal3FromPosition(dto.position),
      settled: false,
      settledAt: null,
    };
  }

  private async invalidateJoinCaches(
    matchId: string,
    userId: string,
  ): Promise<void> {
    await Promise.all([
      this.redisService.del(`matchPlayersData:match:${matchId}:${userId}`),
      this.redisService.del(`matchScoreBoardData:match:${matchId}`),
    ]);
  }

  /** Patch row fields, bust caches, and re-run achievement evaluation. */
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
   * FreeToPlay/Training: always insert a new unsettled row (multi-round in same room).
   * DriftDual/Eliminate (+ others): one row per user+match via upsert (no double find).
   */
  async ensureJoinPlayerRow(
    userId: string,
    stub: CreateMatchPlayerDataDto,
    gameModeIdentity: string,
  ): Promise<{ created: boolean; playerDataId?: string; reused?: boolean }> {
    const matchId = stub.match_id;
    const multiAttempt = MULTI_ATTEMPT_IDENTITIES.has(gameModeIdentity);

    // Multi-attempt modes: always insert a fresh unsettled row (never upsert).
    if (multiAttempt) {
      const created = await this.create(userId, stub, {
        knownMatchId: matchId,
      });
      return {
        created: true,
        playerDataId: String(created._id ?? created.id),
      };
    }

    // Competitive: single atomic upsert — replaces find-unsettled + find-latest + insert.
    const payload = removeUndefined(this.buildJoinStubPayload(userId, stub));
    const { doc, created } =
      await this.matchPlayerDataRepo.upsertByUserAndMatch(
        userId,
        matchId,
        payload,
      );

    if (created) {
      await this.invalidateJoinCaches(matchId, userId);
      return {
        created: true,
        playerDataId: String(doc._id),
      };
    }

    // Matched existing row: reuse if unsettled; do not open another after settle.
    if (doc.settled) {
      return {
        created: false,
        reused: false,
        playerDataId: String(doc._id),
      };
    }

    return {
      created: false,
      reused: true,
      playerDataId: String(doc._id),
    };
  }

  /**
   * Unified settlement:
   * Phase A — scoreboard calc + atomic claimSettle on the resolved unsettled row
   * Phase B — parallel progression (achievements, wallet/level, leaderboard, rank)
   * Phase C — background recent-players
   *
   * Client `xp` / `coins` are accepted for comparison logs only.
   * Wallet, persisted match row, and leaderboard use scoreboard totals.
   */
  async savePlayerMatchData(userId: string, dto: SavePlayerMatchDataDto) {
    try {
      console.log('dto', dto);

      if (!dto.match_id) {
        throw new BadRequestException('Match id required!');
      }

      // Early I/O: match + join row in parallel (both keyed by match_id)
      const [findMatch, unsettled] = await Promise.all([
        this.matchHistoryService.findById(dto.match_id),
        this.resolveUnsettledPlayerRowId(userId, dto.match_id),
      ]);

      const matchId = String(findMatch._id);
      const gameModeId = String(findMatch.gameMode);
      const { playerRowId, alreadySettled, roomType, isPrivateRoom } =
        unsettled;
      const room = { roomType, isPrivateRoom };

      if (alreadySettled) {
        const gameModeIdentity =
          await this.resolveGameModeIdentityForSettle(gameModeId);
        const players = await this.resolveClampedLobbyPlayersForMode(
          gameModeIdentity,
          dto.players,
          gameModeId,
          room,
        );
        return removeUndefined({
          message: 'Match already settled',
          players,
        });
      }

      // Identity overlaps with scoreboard preload (was sequential before)
      const [
        gameModeIdentity,
        preMatchLevel,
        config,
        settleScoreContext,
        userLang,
      ] = await Promise.all([
        this.resolveGameModeIdentityForSettle(gameModeId),
        this.userService.getScoreboardLevelSnapshot(userId),
        this.scoreConfigService.getActive(gameModeId),
        this.resolveSettleScoreContext(userId, gameModeId, matchId),
        this.gameSettService.getUserLang(userId),
      ]);

      const clampedPlayers = this.clampLobbyPlayersForMode(
        gameModeIdentity,
        dto.players,
        config,
        room,
      );

      if (
        this.isLobbyScoreBoardMode(gameModeIdentity) &&
        !clampedPlayers?.length
      ) {
        throw new BadRequestException(
          'players array required for DriftDual and Eliminate settle',
        );
      }

      const activeMicroChlWon = this.filterActiveMicroChallenges(
        dto.microChlWon,
        config,
      );

      // console.log('activeMicroChlWon debug', {
      //   sent: dto.microChlWon,
      //   configChallengeCodes: config.challenges?.map((c) => c.code) ?? [],
      //   activeMicroChlWon,
      // });

      const scoreCalcInput = this.buildSettleScoreCalcInput(
        { ...dto, microChlWon: activeMicroChlWon },
        settleScoreContext,
        room,
      );

      const scored = await this.computeScoreBoardBreakdown(
        config,
        scoreCalcInput,
      );

      console.log('[savePlayerMatchData] xp/coins comparison', {
        client: { xp: dto.xp ?? 0, coins: dto.coins ?? 0 },
        scoreboard: { xp: scored.total_xp, coins: scored.coins },
      });

      const payload = removeUndefined<Partial<MatchDataPayloadType>>({
        userId,
        matchId: dto.match_id,
        position: dto.position,
        stayTop2: dto.stayTop2,
        photoSnaps: dto.photoSnaps,
        microChlWon: activeMicroChlWon,
        finishTimeSec: dto.finish_time,
        dnfReason: dto.dnf_reason,
        xp: scored.total_xp,
        coins: scored.coins,
        rankXP: 0,
        driftScore: scored.drift_score ?? dto.drift_score,
        topSpeed: scored.peak_speed ?? dto.peak_drift_speed,
        longestDriftTime: scored.longest_drift_sec ?? dto.longest_drift_time,
        highestSingleDriftScore: dto.highest_single_drift_score,
        reachedFinal3: reachedFinal3FromPosition(dto.position),
      });

      // ── Phase A: atomic settle claim (must succeed first) ──────────────
      const savedMatchData = await this.claimSettleOnly(
        playerRowId,
        matchId,
        userId,
        payload,
      );

      if (!savedMatchData) {
        return removeUndefined({
          message: 'Match already settled',
          players: clampedPlayers,
        });
      }

      if (clampedPlayers?.length) {
        await this.matchHistoryService.replaceLobbyScoreboard(
          matchId,
          clampedPlayers,
        );
      }

      const hasRewards =
        scored.total_xp > 0 ||
        scored.coins > 0 ||
        (payload.driftScore != null && payload.driftScore > 0);

      const lobbyPeers = this.matchPlayerDataRepo.findByMatchId(matchId, {
        userId: 1,
        driftScore: 1,
        position: 1,
      });

      // ── Phase B: progression fan-out (parallel) ────────────────────────
      const [userAchievement, levelPopUp, rankSettle, missionResult] =
        await Promise.all([
          this.achmProgressService.updateAchievement(savedMatchData, {
            gameModeId,
            userLang,
            gameModeIdentity,
          }),
          hasRewards
            ? this.applyMatchUserRewards(userId, {
                xp: scored.total_xp,
                coins: scored.coins,
                driftScore: payload.driftScore,
              })
            : Promise.resolve(undefined),
          (async () => {
            const rows = await lobbyPeers;
            return this.rankMatchSettleService.applyForSettledMatch({
              userId,
              matchId,
              gameModeIdentity,
              roomType: savedMatchData.roomType,
              isPrivateRoom: savedMatchData.isPrivateRoom === true,
              userLang,
              dto,
              peers: rows.map((row) => ({
                userId: String(row.userId),
                driftScore: row.driftScore,
                position: row.position,
              })),
            });
          })(),
          this.missionEvaluatorService.applyForSettledMatch({
            userId,
            gameModeIdentity,
            roomType: savedMatchData.roomType,
            position: savedMatchData.position ?? dto.position ?? 0,
            dnfReason: savedMatchData.dnfReason ?? dto.dnf_reason ?? 0,
            finishTimeSec:
              savedMatchData.finishTimeSec ?? payload.finishTimeSec ?? 0,
            driftScore: payload.driftScore ?? savedMatchData.driftScore ?? 0,
            topSpeed: payload.topSpeed ?? savedMatchData.topSpeed ?? 0,
            highestSingleDriftScore:
              payload.highestSingleDriftScore ??
              savedMatchData.highestSingleDriftScore ??
              0,
            userLang,
          }),
        ]);

      if (!hasRewards) {
        void this.userService
          .setLiveStatus(userId, UserLiveStatus.ONLINE)
          .catch((err) => console.error('setLiveStatus failed', err));
      }

      // RankXP on match row + period boards — best-effort (not needed for response)
      if (rankSettle) {
        void this.persistMatchRankXp(
          playerRowId,
          matchId,
          userId,
          rankSettle.rankXpDelta,
        ).catch((err) => console.error('persistMatchRankXp failed', err));

        // Boards track XP that actually left/entered the ladder bar (floor/shield clamp).
        const boardDelta = effectiveBoardRankXpDelta({
          previousRankXp: rankSettle.previous?.rankXp ?? 0,
          currentRankXp: rankSettle.current?.rankXp ?? 0,
          calculatedDelta: rankSettle.rankXpDelta,
          events: rankSettle.events ?? [],
        });
        if (boardDelta !== 0) {
          void this.leaderboardService
            .applyRankXpDelta(userId, gameModeId, boardDelta)
            .catch((err) => console.error('applyRankXpDelta failed', err));
        }
      }

      // ── Phase C: best-effort social (non-blocking) ──────────────────────
      void this.linkRecentPlayersAfterMatch(userId, matchId).catch((err) =>
        console.error('linkRecentPlayersAfterMatch failed', err),
      );

      console.log('userAchievement', userAchievement.userAchieved);
      console.log('levelPopUp', levelPopUp);
      console.log('rankSettle', rankSettle);
      console.log('missionPopUp', missionResult.missionPopUp);

      return removeUndefined({
        message: 'Match settled successfully',
        players: clampedPlayers,
        userAchieved:
          userAchievement.userAchieved.length > 0
            ? userAchievement.userAchieved
            : undefined,
        levelPopUp: levelPopUp ?? undefined,
        scoreBoard: this.attachPreMatchLevelFields(
          scored,
          preMatchLevel,
          config.labels ?? DEFAULT_SCOREBOARD_LABELS,
          userLang,
        ),
        rankPopUp: rankSettle?.rankPopUp ?? undefined,
        missionPopUp:
          missionResult.missionPopUp.length > 0
            ? missionResult.missionPopUp
            : undefined,
      });
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Pre-settle validation: clamp lobby player stats for DriftDual/Eliminate only. */
  async validatePlayersBoardData(
    dto: ValidatePlayersBoardDataDto,
  ): Promise<ValidatePlayersBoardDataRes> {
    const match = await this.matchHistoryService.findById(dto.match_id);
    const gameModeId = String(match.gameMode);
    const gameModeIdentity =
      await this.gameModeService.getIdentityById(gameModeId);

    if (
      !gameModeIdentity ||
      !LOBBY_SCORE_BOARD_IDENTITIES.has(gameModeIdentity)
    ) {
      throw new BadRequestException(
        'Score board is only available for DriftDual and Eliminate modes',
      );
    }

    const [config, room] = await Promise.all([
      this.scoreConfigService.getActive(gameModeId),
      this.resolveMatchRoomContext(dto.match_id),
    ]);

    return {
      players: this.clampLobbyPlayers(dto.players, config, room) ?? [],
    };
  }

  /** Read identity from DB (avoid stale Redis idToIdentity map during settle). */
  private async resolveGameModeIdentityForSettle(
    gameModeId: string,
  ): Promise<string | undefined> {
    const { data } = await this.gameModeService.findById(gameModeId, true, {
      identity: 1,
    });
    return data?.identity;
  }

  /** Lobby rows are only processed for DriftDual / Eliminate. */
  private isLobbyScoreBoardMode(
    gameModeIdentity: string | null | undefined,
  ): boolean {
    return (
      !!gameModeIdentity && LOBBY_SCORE_BOARD_IDENTITIES.has(gameModeIdentity)
    );
  }

  /** Return clamped lobby rows when mode supports in-match scoreboard; else undefined. */
  private clampLobbyPlayersForMode(
    gameModeIdentity: string | null | undefined,
    players: PlayerBoardDataDto[] | undefined,
    config: ScoreConfigConstants,
    room?: { roomType?: number | null; isPrivateRoom?: boolean | null },
  ): PlayerBoardDataRes[] | undefined {
    if (!this.isLobbyScoreBoardMode(gameModeIdentity) || !players?.length) {
      return undefined;
    }

    return this.clampLobbyPlayers(players, config, room);
  }

  /** Load active score config then clamp lobby payload (idempotent settle path). */
  private async resolveClampedLobbyPlayersForMode(
    gameModeIdentity: string | null | undefined,
    players: PlayerBoardDataDto[] | undefined,
    gameModeId: string,
    room?: { roomType?: number | null; isPrivateRoom?: boolean | null },
  ): Promise<PlayerBoardDataRes[] | undefined> {
    if (!this.isLobbyScoreBoardMode(gameModeIdentity) || !players?.length) {
      return undefined;
    }

    const config = await this.scoreConfigService.getActive(gameModeId);
    return this.clampLobbyPlayers(players, config, room);
  }

  /** Apply score-config input caps to each lobby player row. */
  private clampLobbyPlayers(
    players: PlayerBoardDataDto[] | undefined,
    config: ScoreConfigConstants,
    room?: { roomType?: number | null; isPrivateRoom?: boolean | null },
  ): PlayerBoardDataRes[] | undefined {
    if (!players?.length) {
      return undefined;
    }

    const caps = config.inputCaps;

    return players.map((player) => {
      const clamped = clampScoreBoardInputs(
        {
          driftScore: player.drift_score,
          longestDriftSec: player.longest_drift_time,
          peakSpeed: player.peak_drift_speed,
        },
        caps,
        room,
      );

      return {
        player_name: player.player_name,
        playerId: String(player.playerId ?? ''),
        ...clamped,
        equipped_avatar: player.equipped_avatar ?? 0,
        equipped_avatarFrame: player.equipped_avatarFrame ?? 0,
      };
    });
  }

  /** Win streak and first-match-of-day flags excluding the match being settled. */
  private async resolveSettleScoreContext(
    userId: string,
    gameModeId: string,
    excludeMatchId: string,
  ): Promise<{ winStreak: number; isFirstMatchOfDay: boolean }> {
    const [winStreak, isFirstMatchOfDay] = await Promise.all([
      this.matchPlayerDataRepo.getWinStreakForGameMode(
        userId,
        gameModeId,
        excludeMatchId,
      ),
      this.matchPlayerDataRepo.isFirstMatchOfDayForGameMode(
        userId,
        gameModeId,
        excludeMatchId,
      ),
    ]);

    return { winStreak, isFirstMatchOfDay };
  }

  /** Keep only client-reported challenges that are active on the score config. */
  private filterActiveMicroChallenges(
    microChlWon: ChallengeResultDto[] | undefined,
    config: ScoreConfigConstants,
  ): ChallengeResultDto[] {
    if (!microChlWon?.length || !config.challenges?.length) {
      return [];
    }

    const activeCodes = new Set(config.challenges.map((c) => c.code));
    return microChlWon.filter((result) =>
      activeCodes.has(result.challenge_code),
    );
  }

  /** Normalize client settle DTO into calculator input (outcome, streak, room caps). */
  private buildSettleScoreCalcInput(
    dto: SavePlayerMatchDataDto,
    ctx: { winStreak: number; isFirstMatchOfDay: boolean },
    room?: { roomType?: number | null; isPrivateRoom?: boolean | null },
  ): ScoreCalcInput {
    const outcome: MatchOutcome =
      dto.dnf_reason === 0
        ? dto.position !== undefined
          ? dto.position === 1
            ? MatchOutcome.WIN
            : MatchOutcome.LOSS
          : MatchOutcome.LOSS
        : MatchOutcome.LOSS;

    return {
      driftScore: dto.drift_score ?? 0,
      longestDriftSec: dto.longest_drift_time ?? 0,
      peakSpeed: dto.peak_drift_speed ?? 0,
      playTimeSec: dto.finish_time ?? 0,
      outcome,
      // Repo returns prior settled streak only (current match is excluded).
      winStreak: outcome === MatchOutcome.WIN ? ctx.winStreak + 1 : 0,
      isFirstMatchOfDay: ctx.isFirstMatchOfDay,
      isEarlyExit: dto.dnf_reason !== 0 ? true : undefined,
      challengesResults:
        dto.microChlWon && dto.microChlWon.length > 0
          ? dto.microChlWon
          : undefined,
      roomType: room?.roomType ?? undefined,
      isPrivateRoom: room?.isPrivateRoom ?? undefined,
    };
  }

  /** Delegate to ScoreCalculatorService using the active mode config. */
  private async computeScoreBoardBreakdown(
    config: ScoreConfigConstants,
    input: ScoreCalcInput,
  ): Promise<ScoreCalcResult> {
    return this.scoreCalculatorService.calculateMatchScore(input, config);
  }

  /** Merge pre-match level snapshot and localized labels into the scoreboard response. */
  private attachPreMatchLevelFields(
    scored: ScoreCalcResult,
    preMatchLevel: ScoreboardLevelSnapshot,
    labelCopy: ScoreBoardLabelCopy,
    userLang: Language,
  ): ScoreBoardFlat {
    const { currentBase_XP: _currentBaseXp, ...levelForClient } = preMatchLevel;
    return {
      ...scored,
      ...levelForClient,
      match_result: this.localizeMatchResult(scored.match_result, userLang),
      labels: this.buildScoreBoardLabels(labelCopy, userLang),
    };
  }

  /**
   * MatchOutcome is fixed (WIN/LOSS/DRAW); display text comes from i18n common.json.
   */
  private localizeMatchResult(
    outcome: ScoreCalcResult['match_result'],
    lang: Language,
  ): string {
    if (!outcome) return '';

    switch (outcome) {
      case MatchOutcome.WIN:
      case 'WIN':
        return this.localService.translateByI18('common.MATCH_WIN', lang);
      case MatchOutcome.LOSS:
      case 'LOSS':
        return this.localService.translateByI18('common.MATCH_LOSS', lang);
      case MatchOutcome.DRAW:
      case 'DRAW':
        return this.localService.translateByI18('common.MATCH_DRAW', lang);
      default:
        return String(outcome);
    }
  }

  /** Resolve scoreboard label strings for the user's language with DB fallbacks. */
  private buildScoreBoardLabels(
    labels: ScoreBoardLabelCopy,
    lang: Language,
  ): ScoreBoardLabels {
    const t = (field: LocalizedText | undefined, fallback: LocalizedText) =>
      this.localService.translate(field ?? fallback, lang);

    // Title only — strip legacy "{level}" placeholder if still present in DB.
    const levelLabel = t(labels.level, DEFAULT_SCOREBOARD_LABELS.level)
      .replaceAll('{level}', '')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      drift_score: t(labels.drift_score, DEFAULT_SCOREBOARD_LABELS.drift_score),
      longest_drift_sec: t(
        labels.longest_drift_sec,
        DEFAULT_SCOREBOARD_LABELS.longest_drift_sec,
      ),
      peak_speed: t(labels.peak_speed, DEFAULT_SCOREBOARD_LABELS.peak_speed),
      play_time_sec: t(
        labels.play_time_sec,
        DEFAULT_SCOREBOARD_LABELS.play_time_sec,
      ),
      match_result: t(
        labels.match_result,
        DEFAULT_SCOREBOARD_LABELS.match_result,
      ),
      win_streak: t(labels.win_streak, DEFAULT_SCOREBOARD_LABELS.win_streak),
      first_match_of_day: t(
        labels.first_match_of_day,
        DEFAULT_SCOREBOARD_LABELS.first_match_of_day,
      ),
      challenge_rewards: t(
        labels.challenge_rewards,
        DEFAULT_SCOREBOARD_LABELS.challenge_rewards,
      ),
      total_xp: t(labels.total_xp, DEFAULT_SCOREBOARD_LABELS.total_xp),
      coins: t(labels.coins, DEFAULT_SCOREBOARD_LABELS.coins),
      level_progress: t(
        labels.level_progress,
        DEFAULT_SCOREBOARD_LABELS.level_progress,
      ),
      level: levelLabel,
      reward_title: t(
        labels.reward_title ??
          (labels as ScoreBoardLabelCopy & { rewards?: LocalizedText }).rewards,
        DEFAULT_SCOREBOARD_LABELS.reward_title,
      ),
    };
  }

  /** Latest unsettled row for settle; throws if join stub is missing. */
  private async resolveUnsettledPlayerRowId(
    userId: string,
    matchId: string,
  ): Promise<{
    playerRowId: string;
    alreadySettled: boolean;
    roomType?: number;
    isPrivateRoom?: boolean;
  }> {
    let playerRow =
      await this.matchPlayerDataRepo.findLatestUnsettledByUserAndMatch(
        userId,
        matchId,
        { _id: 1, settled: 1, roomType: 1, isPrivateRoom: 1 },
      );

    if (!playerRow) {
      playerRow = await this.matchPlayerDataRepo.findLatestByUserAndMatch(
        userId,
        matchId,
        { _id: 1, settled: 1, roomType: 1, isPrivateRoom: 1 },
      );
    }

    if (!playerRow) {
      throw new NotFoundException(
        'Match player data not found — join match before settling!',
      );
    }

    return {
      playerRowId: String(playerRow._id),
      alreadySettled: Boolean(playerRow.settled),
      roomType:
        playerRow.roomType !== undefined && playerRow.roomType !== null
          ? Number(playerRow.roomType)
          : undefined,
      isPrivateRoom:
        playerRow.isPrivateRoom !== undefined
          ? Boolean(playerRow.isPrivateRoom)
          : undefined,
    };
  }

  /** Match-level room for lobby clamp; any player row on the match is enough. */
  private async resolveMatchRoomContext(
    matchId: string,
  ): Promise<{ roomType?: number; isPrivateRoom?: boolean }> {
    const rows = await this.matchPlayerDataRepo.findByMatchId(matchId, {
      roomType: 1,
      isPrivateRoom: 1,
    });
    const row = rows?.[0];
    if (!row) {
      return {};
    }
    return {
      roomType:
        row.roomType !== undefined && row.roomType !== null
          ? Number(row.roomType)
          : undefined,
      isPrivateRoom:
        row.isPrivateRoom !== undefined
          ? Boolean(row.isPrivateRoom)
          : undefined,
    };
  }

  /** Phase A helper: atomic settle claim only (no progression side-effects). */
  private async claimSettleOnly(
    playerRowId: string,
    matchId: string,
    userId: string,
    payload: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument | null> {
    const settlePayload = { ...payload };

    if (Object.hasOwn(settlePayload, 'settled')) {
      delete (settlePayload as { settled?: boolean }).settled;
    }
    if (Object.hasOwn(settlePayload, 'settledAt')) {
      delete (settlePayload as { settledAt?: Date }).settledAt;
    }

    const claimed = await this.matchPlayerDataRepo.claimSettle(
      playerRowId,
      settlePayload,
    );

    if (!claimed) {
      return null;
    }

    await Promise.all([
      this.redisService.del(`matchPlayersData:${playerRowId}`),
      this.redisService.del(`matchPlayersData:match:${matchId}:${userId}`),
      this.redisService.del(`matchScoreBoardData:match:${matchId}`),
    ]);

    return claimed;
  }

  /** Writes per-match RankXP after a ranked settle (claim already stored 0). */
  private async persistMatchRankXp(
    playerRowId: string,
    matchId: string,
    userId: string,
    rankXP: number,
  ): Promise<void> {
    await this.matchPlayerDataRepo.update(playerRowId, { rankXP });
    await Promise.all([
      this.redisService.del(`matchPlayersData:${playerRowId}`),
      this.redisService.del(`matchPlayersData:match:${matchId}:${userId}`),
    ]);
  }

  /**
   * Phase B helper: atomic wallet $inc + live status $set.
   * Level-up runs only when post-increment XP crossed levelTarget.
   * Returns getUserLevelPopUp-shaped payload only when this match caused a level-up.
   */
  private async applyMatchUserRewards(
    userId: string,
    payload: Partial<MatchDataPayloadType>,
  ): Promise<Partial<LevelProgressPopUp> | undefined> {
    return this.userService.applyMatchWalletInc(
      userId,
      {
        totalXp: payload.xp && payload.xp > 0 ? payload.xp : undefined,
        totalCoins:
          payload.coins && payload.coins > 0 ? payload.coins : undefined,
        totalDriftScore:
          payload.driftScore && payload.driftScore > 0
            ? payload.driftScore
            : undefined,
      },
      { liveStatus: UserLiveStatus.ONLINE },
    );
  }

  /** After settle, record non-friend opponents in each player's recent list. */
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

  /** Delete one player row and related Redis cache keys. */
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

  /** Remove all match-player documents for a user (account wipe). */
  async deleteByUserId(user_id: string) {
    try {
      await this.matchPlayerDataRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Dev helper: randomize finish times on all rows via updateById. */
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

  /** Profile stats: match count, wins, win rate, Eliminate placement histogram. */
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
