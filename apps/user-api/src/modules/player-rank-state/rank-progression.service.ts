import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { RankConfigService } from '../rank-config/rank-config.service';
import { RankConfigConstants } from '../rank-config/types/rank-config.types';
import { PlayerRankStateService } from './player-rank-state.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankRewardService } from '../reward-grant/rank-reward.service';
import { RewardGrantItemStatus } from '../reward-grant/schemas/reward-grant.schema';
import {
  applyRankXpDelta,
  ApplyRankXpOptions,
  RankLadderSnapshot,
  RankProgressionEvent,
  RankProgressionResult,
} from './rank-progression.engine';
import {
  newPeakFullRankPromotes,
  toRankProgressAudits,
} from './rank-progression.audit';
import { MongoEntity } from '@/types/common.type';
import { PlayerRankState } from './schemas/player-rank-state.schema';

export type ApplyRankProgressionOptions = ApplyRankXpOptions & {
  matchId?: string;
  /** Skip resolveSeasonId when caller already knows the season. */
  seasonId?: number;
  /** Skip getActive when caller already loaded rank config. */
  config?: RankConfigConstants;
  /** Skip ensureForUser when caller already loaded seasonal state. */
  currentState?: MongoEntity<PlayerRankState>;
};

export type ApplyRankProgressionResult = RankProgressionResult & {
  seasonId: number;
  previous: RankLadderSnapshot;
  persisted: MongoEntity<PlayerRankState>;
  grantedRewardRanks: PlayerRankNo[];
};

@Injectable()
export class RankProgressionService {
  constructor(
    private readonly rankConfigService: RankConfigService,
    private readonly playerRankStateService: PlayerRankStateService,
    private readonly rankProgressService: RankProgressService,
    @Inject(forwardRef(() => RankRewardService))
    private readonly rankRewards: RankRewardService,
  ) {}

  /**
   * Converts a persisted PlayerRankState document into a pure ladder snapshot.
   * Engine/preview helpers only accept this shape — no Mongoose document methods.
   */
  toSnapshot(
    state: Pick<
      PlayerRankState,
      | 'rank'
      | 'subTier'
      | 'rankXp'
      | 'demotionShieldActive'
      | 'duelWinStreak'
      | 'peakRankThisSeason'
      | 'lastRankedMatchAt'
    >,
  ): RankLadderSnapshot {
    return {
      rank: state.rank,
      subTier: state.subTier,
      rankXp: state.rankXp,
      demotionShieldActive: state.demotionShieldActive,
      duelWinStreak: state.duelWinStreak,
      peakRankThisSeason: state.peakRankThisSeason,
      lastRankedMatchAt: state.lastRankedMatchAt ?? null,
    };
  }

  /**
   * Runs applyRankXpDelta without writing Mongo or granting rewards.
   * Useful for previews/tools; production settle always uses applyToUser.
   */
  preview(
    current: RankLadderSnapshot,
    rankXpDelta: number,
    config: RankConfigConstants,
    options?: ApplyRankXpOptions,
  ): RankProgressionResult {
    return applyRankXpDelta(current, rankXpDelta, config, options);
  }

  /**
   * Load active config + user seasonal state (unless shared), apply RankXP delta, persist ladder.
   * Then grant the first-ever rank-up item for new-peak FULL_RANK_PROMOTE and write rank-progress audits.
   * Clears lastDecayAt when the match touches lastRankedMatchAt (player is active again).
   */
  async applyToUser(
    userId: string,
    rankXpDelta: number,
    options: ApplyRankProgressionOptions = {},
    seasonId?: number,
  ): Promise<ApplyRankProgressionResult> {
    const {
      matchId,
      seasonId: optionsSeasonId,
      config: sharedConfig,
      currentState,
      ...xpOptions
    } = options;

    const config = sharedConfig ?? (await this.rankConfigService.getActive());
    const sid =
      optionsSeasonId ??
      seasonId ??
      currentState?.seasonId ??
      (await this.playerRankStateService.resolveSeasonId());
    const currentDoc =
      currentState ??
      (await this.playerRankStateService.ensureForUser(userId, sid));
    const previous = this.toSnapshot(currentDoc);
    const result = applyRankXpDelta(previous, rankXpDelta, config, xpOptions);

    const persisted = await this.playerRankStateService.updateState(
      userId,
      {
        rank: result.state.rank,
        subTier: result.state.subTier,
        rankXp: result.state.rankXp,
        demotionShieldActive: result.state.demotionShieldActive,
        duelWinStreak: result.state.duelWinStreak,
        peakRankThisSeason: result.state.peakRankThisSeason,
        lastRankedMatchAt: result.state.lastRankedMatchAt,
        ...(xpOptions.touchLastRankedMatchAt === false
          ? {}
          : { lastDecayAt: null }),
      },
      sid,
      currentDoc,
    );

    const grantedRewardRanks = await this.grantAndAudit(
      userId,
      sid,
      previous,
      result.events,
      rankXpDelta,
      xpOptions.now ?? new Date(),
      matchId,
    );

    return {
      ...result,
      seasonId: sid,
      previous,
      persisted,
      grantedRewardRanks,
    };
  }

  /**
   * Filters progression events to FULL_RANK_PROMOTE only (any peak).
   * Prefer newPeakFullRankPromotes for reward gating; this helper is for callers that need all full promotes.
   */
  fullRankPromotes(
    events: RankProgressionEvent[],
  ): Extract<RankProgressionEvent, { type: 'FULL_RANK_PROMOTE' }>[] {
    return events.filter(
      (e): e is Extract<RankProgressionEvent, { type: 'FULL_RANK_PROMOTE' }> =>
        e.type === 'FULL_RANK_PROMOTE',
    );
  }

  /**
   * Full-rank promotion rewards for new seasonal peak promotes (G01 wiring of
   * `RankRewardService.onFullRankPromotion`): `economy.rank_promotion_rc` RC
   * once per (player, season, rank), every season (Rank Rewards R3), plus
   * the rank-up item on the first promotion ever to that rank only (R1, MF5
   * guard: a re-climb in a later season gets no second item); then the
   * rank-progress audits. Both grants are idempotent by key.
   * Returns the ranks whose item was granted (or recorded for the catalog
   * backfill) by this apply.
   */
  private async grantAndAudit(
    userId: string,
    seasonId: number,
    previous: RankLadderSnapshot,
    events: RankProgressionEvent[],
    rankXpDelta: number,
    changedAt: Date,
    matchId?: string,
  ): Promise<PlayerRankNo[]> {
    const promotes = newPeakFullRankPromotes(
      previous.peakRankThisSeason,
      events,
    );
    const gameDataTrnxIdByToRank = new Map<PlayerRankNo, string>();
    const granted: PlayerRankNo[] = [];

    for (const promote of promotes) {
      const { item } = await this.rankRewards.onFullRankPromotion(
        userId,
        seasonId,
        promote.toRank,
        { matchId },
      );
      const status = item.item?.status;
      if (
        item.created &&
        (status === RewardGrantItemStatus.GRANTED ||
          status === RewardGrantItemStatus.PENDING_CATALOG)
      ) {
        granted.push(promote.toRank);
        if (status === RewardGrantItemStatus.GRANTED) {
          gameDataTrnxIdByToRank.set(promote.toRank, item.grantId);
        }
      }
    }

    const progressDocs = toRankProgressAudits(previous, events, {
      userId,
      seasonId,
      rankXpDelta,
      changedAt,
      matchId,
      gameDataTrnxIdByToRank,
    });

    if (progressDocs.length) {
      await this.rankProgressService.createMany(progressDocs);
    }
    return granted;
  }
}
