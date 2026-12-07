import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Season, SeasonSchema } from './schemas/season.schema';
import { SeasonRepository } from './repositories/season.repository';
import { SeasonService } from './season.service';
import { RedisModule } from '../redis/redis.module';
import { RemoteConfigModule } from '../config/config.module';
import { ClockModule } from '../clock/clock.module';
import { RankSeasonService } from './rank-season.service';

/**
 * Read-only season catalog. Admin creates and updates seasons (missions).
 * `RankSeasonService` is the rank season from `season_calendar` (BF21).
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Season.name, schema: SeasonSchema }]),
    forwardRef(() => RedisModule),
    RemoteConfigModule,
    ClockModule,
  ],
  providers: [SeasonService, SeasonRepository, RankSeasonService],
  exports: [SeasonService, RankSeasonService],
})
export class SeasonModule {}
