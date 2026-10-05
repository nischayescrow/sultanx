import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewSeasonScoreService } from './crew-season-score.service';
import { CrewSeasonScoreRepository } from './repositories/crew-season-score.repository';
import {
  CrewSeasonScore,
  CrewSeasonScoreSchema,
} from './schemas/crew-season-score.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewSeasonScore.name, schema: CrewSeasonScoreSchema },
    ]),
  ],
  providers: [CrewSeasonScoreService, CrewSeasonScoreRepository],
  exports: [CrewSeasonScoreService],
})
export class CrewSeasonScoreModule {}
