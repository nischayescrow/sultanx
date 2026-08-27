import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { ScoreConfigModule } from '../score-config/score-config.module';
import { ChallengeController } from './challenge.controller';
import { ChallengeService } from './challenge.service';
import { ChallengeRepository } from './repositories/challenge.repository';
import { Challenge, ChallengeSchema } from './schemas/challenge.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Challenge.name, schema: ChallengeSchema },
    ]),
    GamemodeModule,
    GameSettingModule,
    LocalizationModule,
    RedisModule,
    forwardRef(() => ScoreConfigModule),
  ],
  controllers: [ChallengeController],
  providers: [ChallengeService, ChallengeRepository],
  exports: [ChallengeService],
})
export class ChallengeModule {}
