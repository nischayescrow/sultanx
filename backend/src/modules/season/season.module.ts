import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Season, SeasonSchema } from './schemas/season.schema';
import { SeasonRepository } from './repositories/season.repository';
import { SeasonService } from './season.service';
import { RedisModule } from '../redis/redis.module';

/**
 * Read-only season catalog. Admin creates and updates seasons.
 * Startup requires one active season.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Season.name, schema: SeasonSchema }]),
    forwardRef(() => RedisModule),
  ],
  providers: [SeasonService, SeasonRepository],
  exports: [SeasonService],
})
export class SeasonModule {}
