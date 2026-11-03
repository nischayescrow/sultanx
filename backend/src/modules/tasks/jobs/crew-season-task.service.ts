import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CrewSeasonScoreService } from '@/modules/crew-season-score/crew-season-score.service';

@Injectable()
export class CrewSeasonTaskService {
  constructor(private readonly crewScores: CrewSeasonScoreService) {}

  /**
   * 00:20 Riyadh daily: final crew standings of every ended season, and the
   * Top 10 finisher stamp (Crew System R15). A finished season is skipped.
   */
  @Cron('20 0 * * *', { timeZone: 'Asia/Riyadh' })
  async stampSeasonEndTop10() {
    const results = await this.crewScores.runEndedSeasons();
    for (const result of results) {
      console.log(`Crew season end run: ${JSON.stringify(result)}`);
    }
  }
}
