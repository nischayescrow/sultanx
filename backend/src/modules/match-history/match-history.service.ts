import {
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import {
  MatchHistory,
  MatchHistoryDocument,
  MatchStatus,
} from './schemas/match-history.schema';
import { CreateMatchHistoryDto } from './dto/create-match-history.dto';
import { GamemodeService } from '../gamemode/gamemode.service';
import {
  MatchHistoryPayload,
  MatchLobbyScoreboardRow,
} from './types/match-history.types';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { UserService } from '../user/user.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { FrontEndUpdateMatchDto } from './dto/front-end-update-match-history.dto';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { ANONYMISED_CAPTAIN_NAME } from '../config/keys/account-privacy.schema';

@Injectable()
export class MatchHistoryService {
  private readonly logger = new Logger(MatchHistoryService.name);

  constructor(
    private readonly matchHistoryRepo: MatchHistoryRepository,
    private readonly gameModeService: GamemodeService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matchPlayerDataService: MatchPlayerDataService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
  ) {}

  /** Match by id with optional projection; full reads use Redis before Mongo. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory>> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `matchHistoryData:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<MatchHistory> = JSON.parse(getDataFromRedis);
          return data;
        }
      }

      const findMatch = await this.matchHistoryRepo.findById(id, projection);

      if (!findMatch) {
        this.logger.warn(`Match not found id=${id}`);
        throw new NotFoundException('Match do not found!');
      }

      if (!projection) {
        await this.redisService.set(`matchHistoryData:${id}`, findMatch);
      }

      return findMatch;
    } catch (error) {
      this.logger.error(`findById failed id=${id}: ${error}`);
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
        const getDataFromRedis = await this.redisService.get(
          `matchHistoryData:room:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<MatchHistory> = JSON.parse(getDataFromRedis);
          return data;
        }
      }

      const findMatch = await this.matchHistoryRepo.findByRoomId(
        id,
        projection,
      );

      if (!findMatch) {
        this.logger.warn(`Match not found roomId=${id}`);
        throw new NotFoundException('Match do not found!');
      }

      if (!projection) {
        await this.redisService.set(`matchHistoryData:room:${id}`, findMatch);
      }

      return findMatch;
    } catch (error) {
      this.logger.error(`findByRoomId failed roomId=${id}: ${error}`);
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

      try {
        findmatch = await this.findByRoomId(createMatchHistoryDto.room_id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
        findmatch = null;
      }

      if (!findmatch) {
        gameMode = await this.gameModeService.findById(
          createMatchHistoryDto.game_mode,
        );

        if (!gameMode?.data?.players) {
          this.logger.warn(
            `Game mode not found id=${createMatchHistoryDto.game_mode}`,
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

        // E11000: peer won the CREATED insert — re-read and continue join path
        if (!createdMatch) {
          try {
            findmatch = await this.findByRoomId(createMatchHistoryDto.room_id);
          } catch (error) {
            if (error instanceof NotFoundException) {
              throw new InternalServerErrorException(
                'Error occured while creating the match!!',
              );
            }
            throw error;
          }
        }
      } else {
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

      if (!matchId) {
        throw new InternalServerErrorException(
          'Error occured while creating match!',
        );
      }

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

      const userLang = await this.gameSettingService.getUserLang(user_id);

      return {
        message: this.localService.translateByI18(
          'common.MatchCreatedSuccessfully',
          userLang,
        ),
        match_id: matchId,
      };
    } catch (error) {
      this.logger.error(`create failed userId=${user_id}: ${error}`);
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
        this.logger.warn(`Match history update missed id=${id}`);
        throw new NotFoundException(
          'Error occured while updating match history!',
        );
      }

      await Promise.all([
        this.redisService.del(`matchHistoryData:${updated._id}`),
        this.redisService.del(`matchHistoryData:room:${updated.roomId}`),
      ]);

      const userLang = await this.gameSettingService.getUserLang(userId);

      return {
        status: true,
        message: this.localService.translateByI18(
          'common.MatchHistoryUpdatedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      this.logger.error(`updateById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /**
   * Server settlement (G01, P1 T31): writes the completed history row of a
   * server-owned match under the match id (idempotent), so profile and
   * match-history reads keep working without the client settle.
   */
  async recordServerMatch(
    matchId: string,
    data: {
      gameModeId: string;
      startedAt: Date;
      endedAt: Date;
      scoreboard: MatchLobbyScoreboardRow[];
    },
  ): Promise<void> {
    await this.matchHistoryRepo.upsertServerMatch(matchId, {
      roomId: `server:${matchId}`,
      gameMode: data.gameModeId,
      status: MatchStatus.COMPLETED,
      startedAt: data.startedAt,
      endedAt: data.endedAt,
      scoreboard: data.scoreboard,
    });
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

  /**
   * BF73 (Rank Algorithm #29): the scoreboard of a Drift Duel whose other
   * Captain was voided shows them at 0, so the winner reads as the winner.
   */
  async zeroOpponent(matchId: string, winnerPlayerId: string): Promise<void> {
    const row = await this.matchHistoryRepo.zeroOpponent(
      matchId,
      winnerPlayerId,
    );
    if (!row) return;
    await Promise.all([
      this.redisService.del(`matchHistoryData:${matchId}`),
      this.redisService.del(`matchHistoryData:room:${row.roomId}`),
    ]);
  }

  /**
   * Account purge (`match-history` step, Legal Rule 3): the Captain's rows
   * stay as "Deleted Captain" with `deleted: true`. `ids` = the user id and
   * the public Player ID.
   */
  async anonymiseCaptain(ids: string[]): Promise<number> {
    const touched = await this.matchHistoryRepo.findCaptainMatches(ids);
    if (touched.length === 0) return 0;
    // Cached payloads are keyed by match, not by Captain. Dropped before the
    // rewrite too: once the ids are gone, a retry cannot find these rows.
    const dropCached = () =>
      Promise.all(
        touched.flatMap((m) => [
          this.redisService.del(`matchHistoryData:${m.id}`),
          this.redisService.del(`matchHistoryData:room:${m.roomId}`),
        ]),
      );
    await dropCached();
    await this.matchHistoryRepo.anonymiseCaptain(ids, ANONYMISED_CAPTAIN_NAME);
    await dropCached();
    return touched.length;
  }
}
