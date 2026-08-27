import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ScoreConfig, ScoreConfigSchema } from './schemas/score-config.schema';
import { ScoreConfigService } from './score-config.service';
import { ScoreConfigController } from './score-config.controller';
import { ScoreConfigRepository } from './repository/score-config.repository';
import { RedisModule } from '../redis/redis.module';
import { ScoreCalculatorService } from './score-calculator.service';
import { ChallengeModule } from '../challenge/challenge.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ScoreConfig.name, schema: ScoreConfigSchema },
    ]),
    RedisModule,
    forwardRef(() => ChallengeModule),
  ],
  controllers: [ScoreConfigController],
  providers: [
    ScoreConfigService,
    ScoreConfigRepository,
    ScoreCalculatorService,
  ],
  exports: [ScoreConfigService, ScoreCalculatorService],
})
export class ScoreConfigModule {}
