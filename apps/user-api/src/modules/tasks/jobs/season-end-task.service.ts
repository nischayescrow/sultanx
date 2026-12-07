import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CrewSeasonScoreService } from '@/modules/crew-season-score/crew-season-score.service';
import { SeasonRankResetService } from '@/modules/player-rank-state/season-rank-reset.service';
import { SeasonTrailService } from '@/modules/player-rank-state/season-trail.service';
import { RedisService } from '@/modules/redis/redis.service';

const CHAIN_LOCK = 'season_end_chain';
const CHAIN_LOCK_MS = 60 * 60 * 1000;

/**
 * Season end (BF21): one ordered chain, after the 00:00 Asia/Riyadh reset on
 * the 1st (Rank Algorithm #16). Every step reads the ended season's own rows
 * and is idempotent per season, so a re-run or a catch-up only does what is
 * left:
 * 1. Rank soft reset (#21 / #22): the new season's row for every Captain.
 * 2. Season-end Drift Trails (Rank Rewards #4).
 * 3. Crew season end: final standings + Top 10 stamp (Crew System R15).
 *
 * Battle Pass month jobs (grace end, payout sweep) key on pass months and
 * run on their own schedule; they do not read rank rows.
 *
 * Runs daily at 00:05 Riyadh (a missed night is caught up the next day) and
 * once at start-up, so an API that was down over the reset catches up.
 */
@Injectable()
export class SeasonEndTaskService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeasonEndTaskService.name);

  constructor(
    private readonly rankReset: SeasonRankResetService,
    private readonly seasonTrails: SeasonTrailService,
    private readonly crewScores: CrewSeasonScoreService,
    private readonly redis: RedisService,
  ) {}

  onApplicationBootstrap(): void {
    // Start-up catch-up in the background: never blocks or stops the API.
    void this.runChain('startup');
  }

  @Cron('5 0 * * *', { timeZone: 'Asia/Riyadh' })
  async nightly(): Promise<void> {
    await this.runChain('cron');
  }

  /** The three steps in order; a step that throws stops the later steps. */
  async runChain(trigger: string): Promise<void> {
    const token = `${process.pid}:${Date.now()}`;
    if (!(await this.redis.tryLock(CHAIN_LOCK, token, CHAIN_LOCK_MS))) {
      this.logger.log(`season end chain (${trigger}): already running`);
      return;
    }
    try {
      for (const result of await this.rankReset.runEndedSeasons()) {
        this.logger.log(`Season rank reset: ${JSON.stringify(result)}`);
      }
      for (const result of await this.seasonTrails.runEndedSeasons()) {
        this.logger.log(`Season trail run: ${JSON.stringify(result)}`);
      }
      for (const result of await this.crewScores.runEndedSeasons()) {
        this.logger.log(`Crew season end run: ${JSON.stringify(result)}`);
      }
    } catch (error) {
      this.logger.error(
        `season end chain (${trigger}) failed: ${String(error)}`,
      );
    } finally {
      await this.redis.unlock(CHAIN_LOCK, token);
    }
  }
}
