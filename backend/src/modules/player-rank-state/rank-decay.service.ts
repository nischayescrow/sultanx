import { Injectable } from '@nestjs/common';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankConfigService } from '../rank-config/rank-config.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { RankProgressReason } from '../rank-progress/schemas/rank-progress.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { PlayerRankStateService } from './player-rank-state.service';
import { computeInactivityDecay, RANK_DECAY_TIME_ZONE } from './rank-decay';

const BATCH_SIZE = 100;
const DAY_MS = 86_400_000;

export type RankDecayRunResult = {
  /** Null when no season is current (BF19 §75.9): nothing decays. */
  seasonId: number | null;
  scanned: number;
  decayed: number;
};

@Injectable()
export class RankDecayService {
  constructor(
    private readonly rankConfigService: RankConfigService,
    private readonly playerRankStateService: PlayerRankStateService,
    private readonly stateRepo: PlayerRankStateRepository,
    private readonly rankProgressService: RankProgressService,
  ) {}

  /**
   * Apply Sultan X inactivity decay for the active season.
   * Safe to run daily; catch-up uses lastDecayAt so missed days are applied once.
   */
  async runDailyDecay(now: Date = new Date()): Promise<RankDecayRunResult> {
    const config = await this.rankConfigService.getActive();
    const decay = config.decay;
    const seasonId = await this.playerRankStateService.currentSeasonId(now);
    if (seasonId === null) {
      console.error('rank decay: no active season, nothing to decay');
      return { seasonId: null, scanned: 0, decayed: 0 };
    }
    const appliesToRank = decay.appliesToRank ?? PlayerRankNo.SULTAN_X;
    const inactiveBefore = new Date(now.getTime() - decay.graceDays * DAY_MS);

    let scanned = 0;
    let decayed = 0;
    let afterId: string | undefined;

    for (;;) {
      const batch = await this.stateRepo.findDecayCandidates({
        seasonId,
        rank: appliesToRank,
        floorXp: decay.floorXp,
        inactiveBefore,
        afterId,
        limit: BATCH_SIZE,
      });
      if (!batch.length) break;

      for (const row of batch) {
        scanned += 1;
        const computed = computeInactivityDecay({
          now,
          lastRankedMatchAt: row.lastRankedMatchAt ?? null,
          lastDecayAt: row.lastDecayAt ?? null,
          createdAt: row.createdAt ?? null,
          rankXp: row.rankXp,
          graceDays: decay.graceDays,
          xpPerDay: decay.xpPerDay,
          floorXp: decay.floorXp,
          timeZone: RANK_DECAY_TIME_ZONE,
        });
        if (!computed) continue;

        const userId = String(row.userId);
        try {
          await this.playerRankStateService.updateState(
            userId,
            {
              rankXp: row.rankXp + computed.xpDelta,
              lastDecayAt: computed.nextLastDecayAt,
            },
            seasonId,
          );
          await this.rankProgressService.createMany([
            {
              userId,
              prevRank: row.rank,
              currentRank: row.rank,
              prevSubTier: row.subTier ?? RankSubTier.NONE,
              currentSubTier: row.subTier ?? RankSubTier.NONE,
              seasonId,
              reason: RankProgressReason.DECAY,
              rankXpDelta: computed.xpDelta,
              changedAt: now,
            },
          ]);
          decayed += 1;
        } catch (error) {
          console.error(`Rank decay failed for user ${userId}`, error);
        }
      }

      afterId = String(batch[batch.length - 1]._id);
      if (batch.length < BATCH_SIZE) break;
    }

    return { seasonId, scanned, decayed };
  }
}
