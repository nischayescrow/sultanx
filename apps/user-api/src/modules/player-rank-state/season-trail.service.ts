import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { RemoteConfigService } from '../config/config.service';
import type { DailyRewardWeeksConfig } from '../config/keys/daily-reward-weeks.schema';
import type { SeasonTrailsConfig } from '../config/keys/season-trails.schema';
import { ClockService } from '../clock/clock.service';
import { RedisService } from '../redis/redis.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankRewardService } from '../reward-grant/rank-reward.service';
import { RewardGrantService } from '../reward-grant/reward-grant.service';
import { RewardGrantItemStatus } from '../reward-grant/schemas/reward-grant.schema';
import { TestAccountLookup } from '../test-account/test-account.lookup';
import { PlayerRankStateService } from './player-rank-state.service';

export const SEASON_TRAIL_LOCKED = 'SEASON_TRAIL_LOCKED';
export const SEASON_TRAIL_NOT_RANK_ONLY = 'SEASON_TRAIL_NOT_RANK_ONLY';

const PAGE = 500;
const LOCK_MS = 30 * 60 * 1000;

export type SeasonTrailRunResult =
  | { seasonId: number; status: 'not_ended'; endsAt: Date }
  | { seasonId: number; status: 'no_trail_ids' }
  | { seasonId: number; status: 'busy' }
  | {
      seasonId: number;
      status: 'done';
      eligible: number;
      granted: number;
      pendingCatalog: number;
      alreadyDone: boolean;
    };

/** Item ids the Daily Reward weeks hand out (Day 3 / Day 7). */
function dailyItemIds(weeks: DailyRewardWeeksConfig): Set<string> {
  const ids = new Set<string>();
  for (const w of [...weeks.launch_weeks, ...weeks.weeks]) {
    ids.add(w.day3.item_id);
    ids.add(w.day7.item_id);
  }
  return ids;
}

/**
 * Season-end Drift Trail (Rank Rewards R4, MF5): when a season ends, every
 * Captain whose highest rank that season was Saqr or above gets that
 * season's trail in the tint of that rank (Sultan X = the base design);
 * Salik gets none. Idempotent per (player, season) and per season run.
 *
 * Reads the ended season's own rank-state rows (one per player per season),
 * so it does not race the soft reset, which writes the new season's rows.
 */
@Injectable()
export class SeasonTrailService implements OnModuleInit {
  private readonly logger = new Logger(SeasonTrailService.name);

  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly redis: RedisService,
    private readonly rankStates: PlayerRankStateService,
    @Inject(forwardRef(() => RankRewardService))
    private readonly rankRewards: RankRewardService,
    @Inject(forwardRef(() => RewardGrantService))
    private readonly grants: RewardGrantService,
    /** M26d: QA test accounts get no season-end rewards. */
    @Optional() private readonly testAccounts?: TestAccountLookup,
  ) {}

  onModuleInit(): void {
    this.config.registerGuard('season_trails', (next, current) =>
      this.guardChange(next, current),
    );
  }

  /**
   * - A season whose trail grant has started cannot change or be removed.
   * - Rank reward items exist only as rank rewards (R2): a trail id may not
   *   also be a Daily Reward item.
   */
  private async guardChange(
    next: SeasonTrailsConfig,
    current: SeasonTrailsConfig,
  ): Promise<void> {
    const before = new Map(current.seasons.map((s) => [s.season_id, s]));
    const after = new Map(next.seasons.map((s) => [s.season_id, s]));
    const locked: string[] = [];
    for (const [id, season] of before) {
      if (isDeepStrictEqual(season, after.get(id))) continue;
      if (await this.grants.findSeasonRun(id)) {
        locked.push(`season ${id}`);
      }
    }
    if (locked.length > 0) {
      throw new BadRequestException({
        code: SEASON_TRAIL_LOCKED,
        message: `Trails already granted, cannot change: ${locked.join(', ')}`,
      });
    }

    const daily = dailyItemIds(await this.config.get('daily_reward_weeks'));
    const clash = next.seasons.flatMap((s) =>
      Object.values(s.trails).filter((id) => daily.has(id)),
    );
    if (clash.length > 0) {
      throw new BadRequestException({
        code: SEASON_TRAIL_NOT_RANK_ONLY,
        message: `Season trails are rank rewards only; also a Daily Reward item: ${clash.join(', ')}`,
      });
    }
  }

  /** Runs every calendar season that has ended and has no finished run. */
  async runEndedSeasons(
    at = this.clock.now(),
  ): Promise<SeasonTrailRunResult[]> {
    const calendar = await this.config.get('season_calendar');
    const out: SeasonTrailRunResult[] = [];
    for (const season of calendar.seasons) {
      const { end } = this.clock.seasonBounds(season.id, calendar.seasons);
      if (end > at) break;
      if ((await this.grants.findSeasonRun(season.id))?.status === 'done') {
        continue;
      }
      out.push(await this.runSeasonEnd(season.id, at));
    }
    return out;
  }

  /** Grants one ended season's trails. Safe to re-run; a finished run returns its counts. */
  async runSeasonEnd(
    seasonId: number,
    at = this.clock.now(),
  ): Promise<SeasonTrailRunResult> {
    const calendar = await this.config.get('season_calendar');
    const { end } = this.clock.seasonBounds(seasonId, calendar.seasons);
    if (end > at) {
      return { seasonId, status: 'not_ended', endsAt: end };
    }

    const existing = await this.grants.findSeasonRun(seasonId);
    if (existing?.status === 'done') {
      return {
        seasonId,
        status: 'done',
        eligible: existing.eligible,
        granted: existing.granted,
        pendingCatalog: existing.pendingCatalog,
        alreadyDone: true,
      };
    }

    const season = (await this.config.get('season_trails')).seasons.find(
      (s) => s.season_id === seasonId,
    );
    if (!season) {
      this.logger.warn(
        `SEASON_TRAIL_IDS_MISSING season=${seasonId}: set its trail IDs (ADM-41) to grant the season-end trails`,
      );
      return { seasonId, status: 'no_trail_ids' };
    }

    const lockKey = `season_trail_run:${seasonId}`;
    const token = `${process.pid}:${Date.now()}`;
    if (!(await this.redis.tryLock(lockKey, token, LOCK_MS))) {
      return { seasonId, status: 'busy' };
    }
    try {
      await this.grants.startSeasonRun(seasonId);
      const counts = { eligible: 0, granted: 0, pendingCatalog: 0 };
      let afterId: string | undefined;
      for (;;) {
        const page = await this.rankStates.listSeasonPeaks({
          seasonId,
          peakAtLeast: PlayerRankNo.SAQR,
          afterId,
          limit: PAGE,
        });
        if (page.length === 0) break;
        // M26d: QA test accounts get no season-end rewards (Customer Support #21).
        const testIds =
          (await this.testAccounts?.testIdsIn(
            page.map((row) => String(row.userId)),
          )) ?? new Set<string>();
        for (const row of page) {
          if (testIds.has(String(row.userId))) continue;
          counts.eligible += 1;
          const result = await this.rankRewards.grantSeasonTrail(
            String(row.userId),
            season,
            row.peakRankThisSeason,
          );
          if (result?.item?.status === RewardGrantItemStatus.GRANTED) {
            counts.granted += 1;
          } else if (
            result?.item?.status === RewardGrantItemStatus.PENDING_CATALOG
          ) {
            counts.pendingCatalog += 1;
          }
        }
        afterId = String(page[page.length - 1]._id);
      }
      await this.grants.finishSeasonRun(seasonId, counts, this.clock.now());
      this.logger.log(
        `Season ${seasonId} trails: eligible=${counts.eligible} granted=${counts.granted} pending_catalog=${counts.pendingCatalog}`,
      );
      return { seasonId, status: 'done', ...counts, alreadyDone: false };
    } finally {
      await this.redis.unlock(lockKey, token);
    }
  }
}
