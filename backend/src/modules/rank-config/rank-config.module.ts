import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RedisModule } from '../redis/redis.module';
import { RankConfigController } from './rank-config.controller';
import { RankConfigRepository } from './repositories/rank-config.repository';
import { RankConfigService } from './rank-config.service';
import { RankConfig, RankConfigSchema } from './schemas/rank-config.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RankConfig.name, schema: RankConfigSchema },
    ]),
    RedisModule,
  ],
  controllers: [RankConfigController],
  providers: [RankConfigService, RankConfigRepository],
  exports: [RankConfigService],
})
export class RankConfigModule {}
