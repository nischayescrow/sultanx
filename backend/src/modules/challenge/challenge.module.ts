import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameDataModule } from '../game-data/game-data.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { ScoreConfigModule } from '../score-config/score-config.module';
import { StoreModule } from '../store/store.module';
import { CarGrabConfigController } from './car-grab-config.controller';
import { CarGrabConfigService } from './car-grab-config.service';
import { ChallengeController } from './challenge.controller';
import { CarGrabConfigRepository } from './repositories/car-grab-config.repository';
import { ChallengeRepository } from './repositories/challenge.repository';
import { ChallengeService } from './challenge.service';
import {
  CarGrabConfig,
  CarGrabConfigSchema,
} from './schemas/car-grab-config.schema';
import { Challenge, ChallengeSchema } from './schemas/challenge.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Challenge.name, schema: ChallengeSchema },
      { name: CarGrabConfig.name, schema: CarGrabConfigSchema },
    ]),
    forwardRef(() => GamemodeModule),
    RedisModule,
    LocalizationModule,
    forwardRef(() => GameDataModule),
    forwardRef(() => StoreModule),
    forwardRef(() => ScoreConfigModule),
  ],
  controllers: [ChallengeController, CarGrabConfigController],
  providers: [
    ChallengeService,
    ChallengeRepository,
    CarGrabConfigService,
    CarGrabConfigRepository,
  ],
  exports: [ChallengeService, CarGrabConfigService],
})
export class ChallengeModule {}
