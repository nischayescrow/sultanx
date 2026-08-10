import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { ScoreConfigModule } from '../score-config/score-config.module';
import { ChallengeController } from './challenge.controller';
import { ChallengeRepository } from './repositories/challenge.repository';
import { ChallengeService } from './challenge.service';
import { Challenge, ChallengeSchema } from './schemas/challenge.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Challenge.name, schema: ChallengeSchema },
    ]),
    GamemodeModule,
    RedisModule,
    LocalizationModule,
    forwardRef(() => ScoreConfigModule),
  ],
  controllers: [ChallengeController],
  providers: [ChallengeService, ChallengeRepository],
  exports: [ChallengeService],
})
export class ChallengeModule {}
