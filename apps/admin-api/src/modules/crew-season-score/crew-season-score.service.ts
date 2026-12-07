import { Injectable } from '@nestjs/common';
import { CrewSeasonScoreRepository } from './repositories/crew-season-score.repository';

@Injectable()
export class CrewSeasonScoreService {
  constructor(private readonly scoreRepo: CrewSeasonScoreRepository) {}

  async ensure(crewId: string, seasonId: number): Promise<void> {
    await this.scoreRepo.ensure(crewId, seasonId);
  }

  async findScore(crewId: string, seasonId: number): Promise<number | null> {
    const doc = await this.scoreRepo.findByCrew(crewId, seasonId);
    return doc ? doc.score : null;
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.scoreRepo.deleteByCrewId(crewId);
  }
}
