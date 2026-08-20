import { Injectable } from '@nestjs/common';
import { RankConfigService } from '../rank-config/rank-config.service';
import { RankConfigConstants } from '../rank-config/types/rank-config.types';
import { PlayerRankStateService } from './player-rank-state.service';
import {
  applyRankXpDelta,
  ApplyRankXpOptions,
  RankLadderSnapshot,
  RankProgressionEvent,
  RankProgressionResult,
} from './rank-progression.engine';
import { MongoEntity } from '@/types/common.type';
import { PlayerRankState } from './schemas/player-rank-state.schema';

export type ApplyRankProgressionResult = RankProgressionResult & {
  seasonId: number;
  previous: RankLadderSnapshot;
  persisted: MongoEntity<PlayerRankState>;
};

@Injectable()
export class RankProgressionService {
  constructor(
    private readonly rankConfigService: RankConfigService,
    private readonly playerRankStateService: PlayerRankStateService,
  ) {}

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

  /** Pure preview — does not write DB. */
  preview(
    current: RankLadderSnapshot,
    rankXpDelta: number,
    config: RankConfigConstants,
    options?: ApplyRankXpOptions,
  ): RankProgressionResult {
    return applyRankXpDelta(current, rankXpDelta, config, options);
  }

  /**
   * Load active config + user state, apply RankXP delta, persist ladder fields.
   * Does not grant rank-up rewards (Phase 5) — returns FULL_RANK_PROMOTE events.
   */
  async applyToUser(
    userId: string,
    rankXpDelta: number,
    options: ApplyRankXpOptions = {},
    seasonId?: number,
  ): Promise<ApplyRankProgressionResult> {
    const config = await this.rankConfigService.getActive();
    const sid =
      seasonId ?? (await this.playerRankStateService.resolveSeasonId());
    const currentDoc = await this.playerRankStateService.ensureForUser(
      userId,
      sid,
    );
    const previous = this.toSnapshot(currentDoc);
    const result = applyRankXpDelta(
      previous,
      rankXpDelta,
      config,
      options,
    );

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
      },
      sid,
    );

    return {
      ...result,
      seasonId: sid,
      previous,
      persisted,
    };
  }

  fullRankPromotes(
    events: RankProgressionEvent[],
  ): Extract<
    RankProgressionEvent,
    { type: 'FULL_RANK_PROMOTE' }
  >[] {
    return events.filter(
      (e): e is Extract<RankProgressionEvent, { type: 'FULL_RANK_PROMOTE' }> =>
        e.type === 'FULL_RANK_PROMOTE',
    );
  }
}
