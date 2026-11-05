import { forwardRef, Module } from '@nestjs/common';
import { RemoteConfigModule } from '../config/config.module';
import { AchievementProgressService } from './achievement-progress.service';
import { AchievementProgressController } from './achievement-progress.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { AchmtProgressRepository } from './repositories/achievement-progress.repository';
import {
  AchievementProgress,
  AchievementProgressSchema,
} from './schemas/achievement-progress.schema';
import { AchievementModule } from '../achievement/achievement.module';
import { UserModule } from '../user/user.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { MatchHistoryModule } from '../match-history/match-history.module';
import { MatchPlayerDataModule } from '../match-player-data/match-player-data.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { GameDataModule } from '../gameData/gameData.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';
import { QueueModule } from '../queue/queue.module';
import { AchievementProgressTrxnModule } from '../achievement-progress-trxn/achievement-progress-trxn.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AchievementProgress.name, schema: AchievementProgressSchema },
    ]),
    AchievementModule,
    forwardRef(() => UserModule),
    GamemodeModule,
    forwardRef(() => MatchHistoryModule),
    forwardRef(() => MatchPlayerDataModule),
    AssetDataModule,
    GameDataModule,
    forwardRef(() => GameDataTrxnModule),
    QueueModule,
    GameSettingModule,
    LocalizationModule,
    RedisModule,
    AchievementProgressTrxnModule,
    RemoteConfigModule,
  ],
  controllers: [AchievementProgressController],
  providers: [AchievementProgressService, AchmtProgressRepository],
  exports: [AchievementProgressService],
})
export class AchievementProgressModule {}
