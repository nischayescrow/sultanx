import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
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
import { isHigherPrestige } from './types/player-rank-state.type';
import type { RankCorrection, RankReversal } from './rank-reversal';

export type ApplyRankProgressionOptions = ApplyRankXpOptions & {
  matchId?: string;
  /** Skip resolveSeasonId when caller already knows the season. */
  seasonId?: number;
  /** Skip getActive when caller already loaded rank config. */
  config?: RankConfigConstants;
  /** Skip ensureForUser when caller already loaded seasonal state. */
  currentState?: MongoEntity<PlayerRankState>;
  /**
   * M28 R2 (settle): apply this match's RXP at most once. The state write
   * carries `matchId`; when an earlier attempt already wrote it, nothing is
   * written or granted again (`applied` false). Needs `matchId`.
   */
  oncePerMatch?: boolean;
  /**
   * The ladder before this match, when an earlier attempt already applied it
   * (saved by the caller), so the result is the same as the first time.
   */
  before?: RankLadderSnapshot;
};

export type ApplyRankProgressionResult = RankProgressionResult & {
  seasonId: number;
  previous: RankLadderSnapshot;
  persisted: MongoEntity<PlayerRankState>;
  grantedRewardRanks: PlayerRankNo[];
  /** False when `oncePerMatch` found this match already applied. */
  applied: boolean;
};

@Injectable()
export class RankProgressionService {
  private readonly logger = new Logger(RankProgressionService.name);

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
      oncePerMatch,
      before,
      ...xpOptions
    } = options;
    const once = oncePerMatch === true && !!matchId;

    const config = sharedConfig ?? (await this.rankConfigService.getActive());
    const sid =
      optionsSeasonId ??
      seasonId ??
      currentState?.seasonId ??
      (await this.playerRankStateService.resolveSeasonId());
    const currentDoc =
      currentState ??
      (await this.playerRankStateService.ensureForUser(userId, sid));
    const previous = (once ? before : undefined) ?? this.toSnapshot(currentDoc);
    const result = applyRankXpDelta(previous, rankXpDelta, config, xpOptions);
    const patch = {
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
    };

    let persisted: MongoEntity<PlayerRankState>;
    let applied = true;
    if (once && matchId) {
      const res = await this.playerRankStateService.updateStateOnce(
        userId,
        patch,
        sid,
        currentDoc,
        matchId,
      );
      persisted = res.doc;
      applied = res.applied;
    } else {
      persisted = await this.playerRankStateService.updateState(
        userId,
        patch,
        sid,
        currentDoc,
      );
    }

    const audit = () =>
      this.grantAndAudit(
        userId,
        sid,
        previous,
        result.events,
        rankXpDelta,
        xpOptions.now ?? new Date(),
        matchId,
      );
    // Once mode: the RXP is in, so a failed grant is logged, not thrown (a
    // settle retry finds the match applied and would not grant again).
    const grantedRewardRanks = !applied
      ? []
      : once
        ? await audit().catch((err) => {
            this.logger.error(
              `rank rewards user=${userId} match=${matchId}: ${String(err)}`,
            );
            return [] as PlayerRankNo[];
          })
        : await audit();

    return {
      ...result,
      seasonId: sid,
      previous,
      persisted,
      grantedRewardRanks,
      applied,
    };
  }

  /**
   * BF69 (Anti-Cheat #12): takes a voided match off its season's ladder once.
   * Rewards already paid stay. Only a voided loss that is given back can lift
   * the Captain one full rank; that rank then pays its promotion as always
   * (once per key, so never a second time).
   */
  async reverseMatch(
    userId: string,
    seasonId: number,
    match: Parameters<PlayerRankStateService['reverseMatch']>[2],
  ): Promise<RankReversal | null> {
    const done = await this.playerRankStateService.reverseMatch(
      userId,
      seasonId,
      match,
    );
    if (done) await this.payPromotion(userId, seasonId, match.matchId, done);
    return done;
  }

  /**
   * BF73 (Rank Algorithm #29): adds the RXP a corrected match was missing to
   * its season's ladder once. A full rank-up it causes pays its promotion as
   * always (once per key).
   */
  async correctMatch(
    userId: string,
    seasonId: number,
    match: Parameters<PlayerRankStateService['correctMatch']>[2],
  ): Promise<RankCorrection | null> {
    const done = await this.playerRankStateService.correctMatch(
      userId,
      seasonId,
      match,
    );
    if (done) await this.payPromotion(userId, seasonId, match.matchId, done);
    return done;
  }

  private async payPromotion(
    userId: string,
    seasonId: number,
    matchId: string,
    move: RankReversal | RankCorrection,
  ): Promise<void> {
    if (!isHigherPrestige(move.to.rank, move.from.rank)) return;
    await this.rankRewards.onFullRankPromotion(userId, seasonId, move.to.rank, {
      matchId,
    });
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
