import {
  BadRequestException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleInit,
} from '@nestjs/common';
import { ClockService } from '../clock/clock.service';
import { riyadhMonthKey } from '../clock/clock.util';
import {
  SEASON_STARTED,
  startedSeasonChanges,
} from '../config/keys/season-calendar.guard';
import { RemoteConfigService } from '../config/config.service';
import type { SeasonDef } from '../config/keys/season-calendar.schema';
import { Season } from './schemas/season.schema';
import { SeasonService } from './season.service';

/**
 * A rank season read from `season_calendar` (BF21: one season source for
 * rank, RXP boards and crew scores). Same shape as the legacy `seasons`
 * document so season readers keep working.
 *
 * - `startDate`: first instant of the season (Asia/Riyadh 00:00 on the 1st).
 *   Before Season 1 (pre-launch QA) it is the epoch: everything before the
 *   soft launch counts toward Season 1.
 * - `endDate`: last instant of the season (1 ms before `endsAt`).
 * - `endsAt`: the soft-reset instant, 00:00 Asia/Riyadh on the 1st of the
 *   month after the season (Rank Algorithm #16).
 */
export type RankSeason = Season & {
  endsAt: Date;
  /** True before Season 1 starts (the clock answers Season 1). */
  preLaunch: boolean;
};

const WEEK_MS = 7 * 86_400_000;

/**
 * Rank season clock. Rank rows (`player-rank-state.seasonId`), the season
 * ladder boards and crew season scores use this season number, which is the
 * 1-based position on the `season_calendar` list. Missions still read the
 * admin `seasons` collection (`SeasonService`).
 */
@Injectable()
export class RankSeasonService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(RankSeasonService.name);

  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly legacySeasons: SeasonService,
  ) {}

  /**
   * BF68 B1: a season that has started cannot be changed or removed through
   * the config API (ADM-41 locks it on the page; this is the server rule).
   */
  onModuleInit(): void {
    this.config.registerGuard('season_calendar', (next, current, at) => {
      const issues = startedSeasonChanges(next, current, riyadhMonthKey(at));
      if (issues.length > 0) {
        throw new BadRequestException({
          message: `A started season cannot change: ${issues.join('; ')}`,
          code: SEASON_STARTED,
          issues: issues.map((issue) => {
            const [path, ...rest] = issue.split(': ');
            return { path, message: rest.join(': ') };
          }),
        });
      }
    });
  }

  /**
   * Start-up guard (BF21, with BF19): the API always starts. It logs the rank
   * season and logs at error level when `season_calendar` has run out (the
   * clock is repeating the last season's length) and at warn level during the
   * last listed season, so Live Ops adds the next season in time. The
   * season-end chain (`SeasonEndTaskService`) catches up any missed reset.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const c = await this.coverage();
      if (c.pastList) {
        this.logger.error(
          `season_calendar ran out: rank season ${c.seasonId} is past the ${c.listed} listed seasons (repeating the last length); add the next seasons in admin (ADM-41)`,
        );
      } else if (c.inLastListed) {
        this.logger.warn(
          `season_calendar: rank season ${c.seasonId} is the last listed season; add the next season in admin (ADM-41) before it ends`,
        );
      } else {
        this.logger.log(`rank season ${c.seasonId} (season_calendar)`);
      }
    } catch (error) {
      this.logger.error(`rank season start-up check failed: ${String(error)}`);
    }
    await this.checkLegacyMatch();
  }

  /**
   * Start-up check (BF21, Maulik §95.24): the admin `seasons` collection
   * (missions) and `season_calendar` (rank) must agree on the current
   * season's id and its start / end days (Asia/Riyadh). A mismatch logs at
   * error level; the API still starts. Before Season 1 only the id and the
   * end day are compared (the rank clock starts pre-launch play at the epoch).
   * With no current admin season `SeasonService` already logs the error.
   */
  async checkLegacyMatch(at: Date = this.clock.now()): Promise<string[]> {
    try {
      const [rank, legacy] = await Promise.all([
        this.seasonAt(at),
        this.legacySeasons.currentSeason(at),
      ]);
      if (!legacy) return [];
      const day = (d: Date | string | undefined) =>
        this.legacySeasons.riyadhDay(d);
      const diffs: string[] = [];
      if (legacy.seasonId !== rank.seasonId) {
        diffs.push(`seasonId ${legacy.seasonId} vs ${rank.seasonId}`);
      }
      if (!rank.preLaunch && day(legacy.startDate) !== day(rank.startDate)) {
        diffs.push(
          `start ${day(legacy.startDate)} vs ${day(rank.startDate)} (Riyadh day)`,
        );
      }
      if (day(legacy.endDate) !== day(rank.endDate)) {
        diffs.push(
          `end ${day(legacy.endDate)} vs ${day(rank.endDate)} (Riyadh day)`,
        );
      }
      if (diffs.length) {
        this.logger.error(
          `seasons (missions) and season_calendar (rank) disagree on the current season: ${diffs.join('; ')}; fix the admin season or season_calendar (ADM-41)`,
        );
      }
      return diffs;
    } catch (error) {
      this.logger.error(
        `seasons vs season_calendar check failed: ${String(error)}`,
      );
      return [];
    }
  }

  private async seasons(): Promise<readonly SeasonDef[]> {
    return (await this.config.get('season_calendar')).seasons;
  }

  /**
   * Season number at `at`; Season 1 before the first listed season.
   * Pre-launch play counting as Season 1 (Maulik §95.25) only affects dev /
   * staging: production has no ranked play before the soft launch (Season 1
   * starts 1 Jan 2027, Asia/Riyadh).
   */
  async seasonIdAt(at: Date = this.clock.now()): Promise<number> {
    return Math.max(1, this.clock.seasonIndex(await this.seasons(), at));
  }

  /** The rank season at `at` (never null: pre-launch answers Season 1). */
  async seasonAt(at: Date = this.clock.now()): Promise<RankSeason> {
    const seasons = await this.seasons();
    const index = this.clock.seasonIndex(seasons, at);
    return this.view(Math.max(1, index), seasons, index === 0);
  }

  /** The rank season `seasonId` (listed or repeated past the list end). */
  async bySeasonId(seasonId: number): Promise<RankSeason> {
    return this.view(seasonId, await this.seasons(), false);
  }

  /** Start (inclusive) and end (exclusive, = reset instant) of a season. */
  async bounds(seasonId: number): Promise<{ start: Date; end: Date }> {
    return this.clock.seasonBounds(seasonId, await this.seasons());
  }

  /**
   * Calendar coverage for the start-up guard: the season at `at`, how many
   * seasons are listed, and whether `at` is past the listed ones (the clock
   * then repeats the last season's length).
   */
  async coverage(at: Date = this.clock.now()): Promise<{
    seasonId: number;
    listed: number;
    pastList: boolean;
    inLastListed: boolean;
  }> {
    const seasons = await this.seasons();
    const index = this.clock.seasonIndex(seasons, at);
    return {
      seasonId: Math.max(1, index),
      listed: seasons.length,
      pastList: index > seasons.length,
      inLastListed: index === seasons.length,
    };
  }

  private view(
    seasonId: number,
    seasons: readonly SeasonDef[],
    preLaunch: boolean,
  ): RankSeason {
    const { start, end } = this.clock.seasonBounds(seasonId, seasons);
    const def = seasons[seasonId - 1];
    const name = def?.name ?? null;
    return {
      seasonId,
      name: {
        en: name?.en ?? `Season ${seasonId}`,
        ar: name?.ar ?? (null as unknown as string),
      },
      startDate: preLaunch ? new Date(0) : start,
      endDate: new Date(end.getTime() - 1),
      endsAt: end,
      totalWeeks: Math.max(
        1,
        Math.round((end.getTime() - start.getTime()) / WEEK_MS),
      ),
      isActive: true,
      preLaunch,
    };
  }
}
