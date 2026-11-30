import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import {
  SEASON_TRAIL_TINTS,
  SeasonTrailTint,
} from '../config/keys/season-trails.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { RedisService } from '../redis/redis.service';
import { RankSeasonService } from '../season/rank-season.service';
import { TestAccountLookup } from '../test-account/test-account.lookup';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { PlayerRankStateService } from './player-rank-state.service';
import { getLadderTier } from './rank-progression.engine';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { RankSubTier } from './schemas/player-rank-state.schema';
import {
  SeasonRankResetRun,
  SeasonRankResetRunDocument,
} from './schemas/season-rank-reset-run.schema';
import { RANK_NAME_BY_NO } from './season-rank-reset';

const PAGE = 500;
const CHUNK = 25;
const LOCK_MS = 30 * 60 * 1000;

export type SeasonRankResetResult =
  | { fromSeasonId: number; status: 'not_ended'; endsAt: Date }
  | { fromSeasonId: number; status: 'busy' }
  | {
      fromSeasonId: number;
      toSeasonId: number;
      status: 'done';
      scanned: number;
      created: number;
      alreadyDone: boolean;
    };

/** PRG-04b/c/d data (SeasonEnd-Master): old card → new card + trail line. */
export type SeasonEndRevealView = {
  ended: {
    seasonId: number;
    name: string;
    /** Rank at season end ("Season N · highest rank"). */
    rank: PlayerRankNo;
  };
  start: {
    seasonId: number;
    name: string;
    rank: PlayerRankNo;
    subTier: RankSubTier;
    rankXp: number;
    /** Sub-tier size for the RXP bar ("565 / 750"). */
    xpPerSubTier: number;
  };
  /**
   * Season-end Drift Trail line (Rank Rewards #4): Saqr and above, in the
   * tint of the rank (Sultan X = the new base design). Null for Salik and
   * QA test accounts (#6). `itemId` is null until Live Ops sets the season's
   * trail IDs.
   */
  trail: { tint: SeasonTrailTint; itemId: string | null } | null;
};

/**
 * Season-end soft reset (BF21, Rank Algorithm #16 / #21 / #22 / #27).
 *
 * The rule itself lives in `PlayerRankStateService.ensureForUser`: a
 * Captain's first read of a new season creates the row from the soft reset
 * of their latest earlier row, so a login right after 00:00 is already
 * correct. This batch creates the new season's row for every Captain of the
 * ended season (season boards, crew scores and `User.rank` all move at the
 * reset) and records the run. Idempotent: the (userId, seasonId) index makes
 * each row once; a finished run is skipped.
 */
@Injectable()
export class SeasonRankResetService {
  private readonly logger = new Logger(SeasonRankResetService.name);

  constructor(
    @InjectModel(SeasonRankResetRun.name)
    private readonly runs: Model<SeasonRankResetRunDocument>,
    private readonly rankStates: PlayerRankStateService,
    private readonly stateRepo: PlayerRankStateRepository,
    private readonly rankSeasons: RankSeasonService,
    private readonly rankConfigService: RankConfigService,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly redis: RedisService,
    private readonly gameSettings: GameSettingService,
    private readonly localization: LocalizationService,
    /** M26d: QA test accounts get no season-end rewards. */
    @Optional() private readonly testAccounts?: TestAccountLookup,
  ) {}

  /** Resets every ended season (oldest first) whose run has not finished. */
  async runEndedSeasons(
    at: Date = this.clock.now(),
  ): Promise<SeasonRankResetResult[]> {
    const current = await this.rankSeasons.seasonIdAt(at);
    const out: SeasonRankResetResult[] = [];
    for (let fromSeasonId = 1; fromSeasonId < current; fromSeasonId += 1) {
      const run = await this.runs.findOne({ fromSeasonId }).lean();
      if (run?.status === 'done') continue;
      const result = await this.softReset(fromSeasonId, at);
      out.push(result);
      // Seasons reset in order: stop until this one has finished.
      if (result.status !== 'done') break;
    }
    return out;
  }

  /** Soft reset of one ended season into the next. Safe to re-run. */
  async softReset(
    fromSeasonId: number,
    at: Date = this.clock.now(),
  ): Promise<SeasonRankResetResult> {
    const { end } = await this.rankSeasons.bounds(fromSeasonId);
    if (end > at) {
      return { fromSeasonId, status: 'not_ended', endsAt: end };
    }
    const toSeasonId = fromSeasonId + 1;
    const existing = await this.runs.findOne({ fromSeasonId }).lean();
    if (existing?.status === 'done') {
      return {
        fromSeasonId,
        toSeasonId,
        status: 'done',
        scanned: existing.scanned,
        created: existing.created,
        alreadyDone: true,
      };
    }

    const lockKey = `season_rank_reset:${fromSeasonId}`;
    const token = `${process.pid}:${Date.now()}`;
    if (!(await this.redis.tryLock(lockKey, token, LOCK_MS))) {
      return { fromSeasonId, status: 'busy' };
    }
    try {
      await this.runs.updateOne(
        { fromSeasonId },
        {
          $set: { status: 'running', toSeasonId },
          $setOnInsert: { startedAt: this.clock.now(), scanned: 0, created: 0 },
        },
        { upsert: true },
      );
      const syncDisplay =
        toSeasonId === (await this.rankSeasons.seasonIdAt(this.clock.now()));
      let scanned = 0;
      let created = 0;
      let afterId: string | undefined;
      for (;;) {
        const page = await this.stateRepo.listSeasonUserIds({
          seasonId: fromSeasonId,
          afterId,
          limit: PAGE,
        });
        if (page.length === 0) break;
        for (let i = 0; i < page.length; i += CHUNK) {
          const made = await Promise.all(
            page
              .slice(i, i + CHUNK)
              .map((row) =>
                this.resetOne(String(row.userId), toSeasonId, syncDisplay),
              ),
          );
          created += made.filter(Boolean).length;
        }
        scanned += page.length;
        afterId = String(page[page.length - 1]._id);
      }
      await this.runs.updateOne(
        { fromSeasonId },
        {
          $set: {
            status: 'done',
            scanned,
            created,
            finishedAt: this.clock.now(),
          },
        },
      );
      this.logger.log(
        `SEASON_RANK_RESET season=${fromSeasonId}→${toSeasonId} scanned=${scanned} created=${created}`,
      );
      return {
        fromSeasonId,
        toSeasonId,
        status: 'done',
        scanned,
        created,
        alreadyDone: false,
      };
    } finally {
      await this.redis.unlock(lockKey, token);
    }
  }

  /** One Captain: the new season's row (true when this call created it). */
  private async resetOne(
    userId: string,
    toSeasonId: number,
    syncDisplay: boolean,
  ): Promise<boolean> {
    try {
      const had = await this.stateRepo.findByUserAndSeason(userId, toSeasonId, {
        _id: 1,
      });
      const row = await this.rankStates.ensureForUser(userId, toSeasonId);
      if (syncDisplay) {
        await this.rankStates.syncUserDisplayRank(userId, row.rank);
      }
      return !had;
    } catch (error) {
      this.logger.error(
        `soft reset failed for ${userId} → season ${toSeasonId}: ${String(error)}`,
      );
      return false;
    }
  }

  /**
   * PRG-04: the season-end reveal, once per Captain per season at the first
   * login after the reset (Rank #16). Null when there is nothing to show
   * (first season, or already shown).
   */
  async getReveal(userId: string): Promise<SeasonEndRevealView | null> {
    const state = await this.rankStates.ensureForCurrentSeason(userId);
    const reveal = state?.seasonEndReveal;
    if (!state || !reveal || reveal.shownAt) return null;

    const [ended, start, ladder, lang, trails, isTest] = await Promise.all([
      this.rankSeasons.bySeasonId(reveal.fromSeasonId),
      this.rankSeasons.bySeasonId(state.seasonId),
      this.rankConfigService.getActive(),
      this.gameSettings.getUserLang(userId),
      this.config.get('season_trails'),
      this.testAccounts?.isTest(userId) ?? Promise.resolve(false),
    ]);
    const tintName = RANK_NAME_BY_NO[reveal.endRank];
    const tint = (SEASON_TRAIL_TINTS as readonly string[]).includes(tintName)
      ? (tintName as SeasonTrailTint)
      : null;
    const seasonTrails = trails.seasons.find(
      (s) => s.season_id === reveal.fromSeasonId,
    );
    return {
      ended: {
        seasonId: ended.seasonId,
        name: this.localization.translate(ended.name, lang) || ended.name.en,
        rank: reveal.endRank,
      },
      start: {
        seasonId: start.seasonId,
        name: this.localization.translate(start.name, lang) || start.name.en,
        rank: state.rank,
        subTier: state.subTier,
        rankXp: state.rankXp,
        xpPerSubTier: getLadderTier(ladder, state.rank).xpPerSubTier,
      },
      trail:
        tint && !isTest
          ? { tint, itemId: seasonTrails?.trails[tint] ?? null }
          : null,
    };
  }

  /** PRG-04 shown: marks the current season's reveal seen. Idempotent. */
  async ackReveal(userId: string): Promise<{ shown: boolean }> {
    const state = await this.rankStates.ensureForCurrentSeason(userId);
    if (!state?.seasonEndReveal) return { shown: false };
    if (!state.seasonEndReveal.shownAt) {
      await this.rankStates.updateState(
        userId,
        {
          seasonEndReveal: {
            ...state.seasonEndReveal,
            shownAt: this.clock.now(),
          },
        },
        state.seasonId,
        state,
      );
    }
    return { shown: true };
  }
}
