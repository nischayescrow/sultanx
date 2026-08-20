import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Season, SeasonSchema } from './schemas/season.schema';
import { SeasonRepository } from './repositories/season.repository';
import { SeasonService } from './season.service';
// HTTP controller stays off until admin/season APIs are needed.
// import { SeasonController } from './season.controller';

/**
 * Temporary season foundation for RankXP (seasonId=1).
 * Battle-pass / mission modules remain disabled in AppModule.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Season.name, schema: SeasonSchema }]),
  ],
  // controllers: [SeasonController],
  providers: [SeasonService, SeasonRepository],
  exports: [SeasonService],
})
export class SeasonModule {}
