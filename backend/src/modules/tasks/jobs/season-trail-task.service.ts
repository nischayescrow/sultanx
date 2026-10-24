import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SeasonTrailService } from '@/modules/player-rank-state/season-trail.service';

@Injectable()
export class SeasonTrailTaskService {
  constructor(private readonly seasonTrails: SeasonTrailService) {}

  /**
   * 00:10 Riyadh daily: grants the season-end Drift Trails of every season
   * that has ended and has no finished run (Rank Rewards R4, MF5). Seasons
   * end at 00:00 Riyadh on the 1st; a season without trail IDs is retried
   * the next day.
   */
  @Cron('10 0 * * *', { timeZone: 'Asia/Riyadh' })
  async grantSeasonEndTrails() {
    const results = await this.seasonTrails.runEndedSeasons();
    for (const result of results) {
      console.log(`Season trail run: ${JSON.stringify(result)}`);
    }
  }
}
