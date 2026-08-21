import { Injectable, NotImplementedException } from '@nestjs/common';
import { RankConfigService } from '../rank-config/rank-config.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { mapPeakRankToSoftReset } from './season-rank-reset';

/**
 * Future season rollover. **Not invoked in v1** (temp `seasonId: 1`, no Battle Pass).
 *
 * When a new season activates, implement {@link softReset} as a batched cron:
 * - Read previous `player-rank-state.peakRankThisSeason`
 * - {@link mapPeakRankToSoftReset} → new row for `toSeasonId`
 * - `PlayerRankStateService.invalidateAllForUser` + `syncUserDisplayRank`
 *
 * Placement RankXP rules stay out of the calculator until this service writes
 * `placementRemaining > 0`.
 */
@Injectable()
export class SeasonRankResetService {
  constructor(private readonly rankConfigService: RankConfigService) {}

  /** Preview-only helper for tests / admin tools. Safe in v1. */
  async previewSoftResetLanding(peakRank: PlayerRankNo) {
    const config = await this.rankConfigService.getActive();
    return mapPeakRankToSoftReset(peakRank, config);
  }

  /**
   * Batch copy ladder rows from `fromSeasonId` → `toSeasonId` using the PDF table.
   * Throws until multi-season ships — do not call from production crons yet.
   */
  async softReset(
    _fromSeasonId: number,
    _toSeasonId: number,
  ): Promise<never> {
    throw new NotImplementedException(
      'Season soft-reset is deferred until multi-season / Battle Pass. Temp seasonId=1 stays active.',
    );
  }
}
