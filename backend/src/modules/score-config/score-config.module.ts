import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ChallengeModule } from '../challenge/challenge.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { ScoreConfigController } from './score-config.controller';
import { ScoreConfigRepository } from './repositories/score-config.repository';
import { ScoreConfigService } from './score-config.service';
import {
  ScoreConfig,
  ScoreConfigSchema,
} from './schemas/score-config.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ScoreConfig.name, schema: ScoreConfigSchema },
    ]),
    forwardRef(() => ChallengeModule),
    forwardRef(() => GamemodeModule),
    LocalizationModule,
    RedisModule,
  ],
  controllers: [ScoreConfigController],
  providers: [ScoreConfigService, ScoreConfigRepository],
  exports: [ScoreConfigService],
})
export class ScoreConfigModule {}
