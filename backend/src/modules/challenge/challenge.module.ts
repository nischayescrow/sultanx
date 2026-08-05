import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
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
  ],
  controllers: [ChallengeController],
  providers: [ChallengeService, ChallengeRepository],
  exports: [ChallengeService],
})
export class ChallengeModule {}
