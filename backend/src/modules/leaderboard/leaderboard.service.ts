import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from './dto/create-leaderboard.dto';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { UserService } from '../user/user.service';
import {
  LEADERBOARD_PERIOD_SORT_FIELD,
  Leaderboard,
  LeaderboardPeriod,
  LeaderboardScope,
  LeaderboardSortField,
} from './schemas/leaderboard.schema';
import { GamemodeService } from '../gamemode/gamemode.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { SeasonService } from '../season/season.service';
import { LeaderboardTableResDoc } from './types/leaderboard.type';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RankedMode } from '../rank-config/types/rank-xp.types';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { LocalizedText } from '../localization/schema/localizedText.schema';
import { ANONYMISED_CAPTAIN_NAME } from '../config/keys/account-privacy.schema';

const RANKED_LEADERBOARD_IDENTITIES = [
  RankedMode.DRIFT_DUEL,
  RankedMode.ELIMINATION,
] as const;

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly leaderboardRepo: LeaderboardRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameModeService: GamemodeService,
    private readonly seasonService: SeasonService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    private readonly gameSettingService: GameSettingService,
    private readonly localizationService: LocalizationService,
  ) {}

  /** Load one leaderboard document by Mongo id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>> {
    try {
      return await this.leaderboardRepo.findById(id, projection);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Board row for a user in a specific ranked game mode. */
  async findByUserIdAndMode(
    userId: string,
    gameMode: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>> {
    try {
      const findLeaderboard = await this.leaderboardRepo.findByUserIdAndMode(
        userId,
        gameMode,
        projection,
      );

      if (!findLeaderboard) {
        throw new NotFoundException('Leaderboard do not found!');
      }

      return findLeaderboard;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Create a single leaderboard row if the user does not already have one for the mode. */
  async create(createLeaderboardDto: CreateLeaderboardDto) {
    try {
      const existing = await this.leaderboardRepo.findByUserIdAndMode(
        createLeaderboardDto.userId,
        createLeaderboardDto.gameMode,
      );

      if (existing) {
        throw new BadRequestException('User already have Leaderboard!');
      }

      await this.leaderboardRepo.create(createLeaderboardDto);

      const userLang = await this.gameSettingService.getUserLang(
        createLeaderboardDto.userId,
      );

      return {
        message: this.localizationService.translateByI18(
          'common.LeaderboardRecordCreatedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * One board doc per ranked mode (DriftDual + Eliminate) for the user.
   * Replaces any legacy multi-period / drift-score rows for that user.
   */
  async createUserLeaderBoards(userId: string) {
    try {
      const modeIds = await this.gameModeService.getIdsByIdentities([
        ...RANKED_LEADERBOARD_IDENTITIES,
      ]);

      await this.leaderboardRepo.deleteByUserId(userId);

      const leaderboards: CreateLeaderboardDto[] = [];
      for (const identity of RANKED_LEADERBOARD_IDENTITIES) {
        const gameMode = modeIds.get(identity);
        if (!gameMode) continue;
        leaderboards.push({
          userId,
          gameMode,
          dailyRankXp: 0,
          weeklyRankXp: 0,
          seasonRankXp: 0,
        });
      }

      await this.leaderboardRepo.createMany(leaderboards);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Patch stored period RankXP or related fields on one board document. */
  async updateById(id: string, updateLeaderboardDto: UpdateLeaderboardDto) {
    try {
      updateLeaderboardDto =
        removeUndefined<UpdateLeaderboardDto>(updateLeaderboardDto);

      const updated = await this.leaderboardRepo.update(
        id,
        updateLeaderboardDto,
      );

      const userLang = await this.gameSettingService.getUserLang(
        updated?.userId ? String(updated.userId) : undefined,
      );

      return {
        status: true,
        message: this.localizationService.translateByI18(
          'common.LeaderboardRecordUpdatedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Apply the same RankXP delta to daily / weekly / season counters for the
   * match's game mode. Period resets are handled by cron only.
   */
  async applyRankXpDelta(
    userId: string,
    gameModeId: string,
    rankXpDelta: number,
  ): Promise<void> {
    try {
      if (!gameModeId) {
        throw new BadRequestException('gameMode is required');
      }

      await this.leaderboardRepo.incRankXpDelta(
        userId,
        gameModeId,
        rankXpDelta,
      );
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * BF69 (Anti-Cheat #12): takes a voided match's Rank XP off the daily /
   * weekly / season counters that still hold it (a period that was reset since
   * does not), once per match.
   */
  async takeBackRankXp(
    userId: string,
    gameModeId: string,
    match: {
      matchId: string;
      rankXp: number;
      still: { daily: boolean; weekly: boolean; season: boolean };
    },
  ): Promise<void> {
    const fields: LeaderboardSortField[] = [];
    if (match.still.daily) fields.push('dailyRankXp');
    if (match.still.weekly) fields.push('weeklyRankXp');
    if (match.still.season) fields.push('seasonRankXp');
    if (match.rankXp === 0 || fields.length === 0) return;
    await this.leaderboardRepo.takeBackRankXp(userId, gameModeId, {
      matchId: match.matchId,
      rankXp: match.rankXp,
      fields,
    });
  }

  /**
   * BF73 (Rank Algorithm #29): adds the Rank XP a corrected match was missing
   * to the counters that still hold the match, once per match.
   */
  async addCorrectedRankXp(
    userId: string,
    gameModeId: string,
    match: Parameters<LeaderboardService['takeBackRankXp']>[2],
  ): Promise<void> {
    if (match.rankXp <= 0) return;
    // A match whose loss the rank floor absorbed may have made no row yet.
    await this.leaderboardRepo.incRankXpDelta(userId, gameModeId, 0);
    await this.takeBackRankXp(userId, gameModeId, {
      ...match,
      matchId: `${match.matchId}:corrected`,
      rankXp: -match.rankXp,
    });
  }

  /** Delete one leaderboard record by id. */
  async deleteById(id: string) {
    try {
      const deleted = await this.leaderboardRepo.delete(id);

      const userLang = deleted?.userId
        ? await this.gameSettingService.getUserLang(String(deleted.userId))
        : await this.gameSettingService.getUserLang();

      return {
        message: this.localizationService.translateByI18(
          'common.LeaderboardRecordDeletedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Remove all leaderboard rows for a user (signup reset / account delete). */
  async deleteByUserId(user_id: string) {
    try {
      await this.leaderboardRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Build Unity table: top rows, active season meta, and viewer rank in scope. */
  async getLeaderboard(
    mode: string,
    period: LeaderboardPeriod,
    user_id: string,
    isGlobal: boolean = true,
    _projection?: MongoProjection,
  ): Promise<LeaderboardTableResDoc> {
    try {
      if (!mode) {
        throw new BadRequestException(
          'gameMode is required (DriftDual or Eliminate ObjectId)',
        );
      }

      const sortField = LEADERBOARD_PERIOD_SORT_FIELD[period];
      if (!sortField) {
        throw new BadRequestException('Invalid leaderboard period');
      }

      const scope: LeaderboardScope = isGlobal ? 'global' : 'friends';
      let scopedUserIds: string[] | undefined;

      if (!isGlobal) {
        const friendIds = await this.friendReqService.getAllFriendIds(user_id);
        scopedUserIds = Array.from(new Set([user_id, ...friendIds]));
      }

      const limit = 100;

      const [activeSeason, leaderBoard, userLang] = await Promise.all([
        this.seasonService.requireActiveSeason(),
        this.leaderboardRepo.getLeaderboardWithUsers(
          mode,
          sortField,
          limit,
          1,
          scopedUserIds,
        ),
        this.gameSettingService.getUserLang(user_id),
      ]);

      const seasonName =
        typeof activeSeason.name === 'object' && activeSeason.name
          ? this.localizationService.translate(
              activeSeason.name as LocalizedText,
              userLang,
            ) ||
            (activeSeason.name as LocalizedText).en ||
            ''
          : String(activeSeason.name ?? '');

      const season = {
        name: seasonName,
        endsAt: new Date(activeSeason.endDate).toISOString(),
      };

      if (!leaderBoard || leaderBoard.data.length <= 0) {
        const user = await this.resolveViewerRank(
          user_id,
          mode,
          sortField,
          scope,
          scopedUserIds,
        );

        return {
          season,
          user,
          data: [],
        };
      }

      const user = await this.resolveViewerRank(
        user_id,
        mode,
        sortField,
        scope,
        scopedUserIds,
      );

      return {
        season,
        user,
        data: leaderBoard.data.map((row) => ({
          playerId: row.user_id ?? '',
          position: row.rank ?? 0,
          first_name: row.deleted
            ? ANONYMISED_CAPTAIN_NAME
            : (row.first_name ?? ''),
          avatar_id: row.avatar_id ?? 0,
          equipped_avatarFrame: row.equipped_avatarFrame ?? 0,
          equipped_nameFrame: row.equipped_nameFrame ?? 0,
          rating: row.rating ?? 0,
          status: row.status ?? 0,
          deleted: row.deleted === true,
        })),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Viewer rank for this scope and period.
   * position_change is previous period baseline minus current rank
   * (positive = moved up). The first read of a period stores that rank and
   * sends 0. Period reset clears the baseline.
   */
  private async resolveViewerRank(
    userId: string,
    mode: string,
    sortField: LeaderboardSortField,
    scope: LeaderboardScope,
    scopedUserIds?: string[],
  ): Promise<LeaderboardTableResDoc['user']> {
    try {
      const self = await this.leaderboardRepo.getUserRank(
        userId,
        mode,
        sortField,
        scopedUserIds,
        scope,
      );
      const current = self.rank;
      const previous = self.previousPosition ?? 0;
      let positionChange = 0;

      if (previous > 0) {
        positionChange = previous - current;
      } else if (current > 0) {
        await this.leaderboardRepo.setPreviousPositionIfUnset(
          userId,
          mode,
          sortField,
          scope,
          current,
        );
      }

      return {
        position: current,
        rating: self.rating ?? 0,
        position_change: String(positionChange),
      };
    } catch {
      return {};
    }
  }

  /** Active non-admin players stay on the board. Blocked and admin accounts drop off. */
  async setEligibleForUser(userId: string, eligible: boolean): Promise<void> {
    await this.leaderboardRepo.setEligibleByUserId(userId, eligible);
  }

  /** Zero the RankXP field matching the requested period across all boards. */
  async resetAllLeaderboards(period: LeaderboardPeriod) {
    try {
      if (period === LeaderboardPeriod.TODAY) {
        await this.leaderboardRepo.resetDailyBoards();
      } else if (period === LeaderboardPeriod.WEEKLY) {
        await this.leaderboardRepo.resetWeeklyBoards();
      } else if (period === LeaderboardPeriod.SEASON) {
        await this.leaderboardRepo.resetSeasonBoards();
      } else {
        throw new BadRequestException('Invalid Period!');
      }

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Wipe and recreate ranked boards for every user, then apply sample scores. */
  async seedLeaderboard() {
    try {
      const findUsers = await this.userService.findAll({ _id: 1 });

      if (findUsers && findUsers.length > 0) {
        await this.leaderboardRepo.deleteAll();

        await Promise.all(
          findUsers.map(async (usr) => {
            await this.createUserLeaderBoards(String(usr._id));
          }),
        );

        await this.seedVariedRankXpScores(
          findUsers.map((usr) => String(usr._id)),
        );
      }

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Writes different RankXP period scores so /leaderboard/table ranks diverge
   * across TODAY / WEEKLY / SEASON for DriftDual + Eliminate.
   */
  async seedVariedRankXpScores(userIds: string[]): Promise<void> {
    const sample = userIds.slice(0, Math.min(userIds.length, 40));
    if (sample.length === 0) {
      return;
    }

    const modeIds = await this.gameModeService.getIdsByIdentities([
      ...RANKED_LEADERBOARD_IDENTITIES,
    ]);

    const updates: Promise<void>[] = [];

    sample.forEach((userId, idx) => {
      for (const identity of RANKED_LEADERBOARD_IDENTITIES) {
        const gameMode = modeIds.get(identity);
        if (!gameMode) continue;

        const modeBias = identity === RankedMode.DRIFT_DUEL ? 0 : 250;
        updates.push(
          this.leaderboardRepo.applySimulatedRankXp({
            userId,
            gameMode,
            dailyRankXp: (idx + 1) * 40 + modeBias - idx * 3,
            weeklyRankXp: (idx + 1) * 120 + modeBias * 2 - idx * 7,
            seasonRankXp: (idx + 1) * 400 + modeBias * 3 - idx * 11,
          }),
        );
      }
    });

    await Promise.all(updates);
  }
}
