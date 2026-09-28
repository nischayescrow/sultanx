import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AssetDataModule } from '../assetData/assetData.module';
import { CarModule } from '../car/car.module';
import { GameDataModule } from '../gameData/gameData.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { ScoreConfigModule } from '../score-config/score-config.module';
import { CarGrabConfigService } from './car-grab-config.service';
import { ChallengeController } from './challenge.controller';
import { ChallengeService } from './challenge.service';
import { CarGrabConfigRepository } from './repositories/car-grab-config.repository';
import { ChallengeRepository } from './repositories/challenge.repository';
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
    GamemodeModule,
    GameSettingModule,
    LocalizationModule,
    RedisModule,
    GameDataModule,
    AssetDataModule,
    CarModule,
    forwardRef(() => ScoreConfigModule),
  ],
  controllers: [ChallengeController],
  providers: [
    ChallengeService,
    ChallengeRepository,
    CarGrabConfigService,
    CarGrabConfigRepository,
  ],
  exports: [ChallengeService],
})
export class ChallengeModule {}
