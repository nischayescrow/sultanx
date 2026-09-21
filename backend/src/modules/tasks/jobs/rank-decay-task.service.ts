import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { RankDecayService } from '@/modules/player-rank-state/rank-decay.service';
import { RANK_DECAY_TIME_ZONE } from '@/modules/player-rank-state/rank-decay';

@Injectable()
export class RankDecayTaskService {
  constructor(private readonly rankDecayService: RankDecayService) {}

  /** Midnight cron (rank-decay TZ): applies Sultan X inactivity decay for the active season. */
  @Cron('0 0 * * *', { timeZone: RANK_DECAY_TIME_ZONE })
  async applySultanXInactivityDecay() {
    console.log(
      '<============== Sultan X inactivity decay tick ==============>',
    );
    const result = await this.rankDecayService.runDailyDecay();
    console.log(
      `Rank decay: scanned=${result.scanned} decayed=${result.decayed} season=${result.seasonId}`,
    );
  }
}
