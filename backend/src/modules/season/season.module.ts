import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Season, SeasonSchema } from './schemas/season.schema';
import { SeasonRepository } from './repositories/season.repository';
import { SeasonService } from './season.service';
import { SeasonController } from './season.controller';

/**
 * Season foundation for RankXP + missions (seasonId=1).
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Season.name, schema: SeasonSchema }]),
  ],
  controllers: [SeasonController],
  providers: [SeasonService, SeasonRepository],
  exports: [SeasonService],
})
export class SeasonModule {}
