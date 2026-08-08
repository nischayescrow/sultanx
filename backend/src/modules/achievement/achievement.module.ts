import { Module } from '@nestjs/common';
import { AchievementService } from './achievement.service';
import { AchievementController } from './achievement.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Achievement, AchievementSchema } from './schemas/achievement.schema';
import { AchievementRepository } from './repositories/achievement.repository';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { GameDataModule } from '../gameData/gameData.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Achievement.name, schema: AchievementSchema },
    ]),
    RedisModule,
    LocalizationModule,
    GamemodeModule,
    AssetDataModule,
    GameDataModule,
  ],
  controllers: [AchievementController],
  providers: [AchievementService, AchievementRepository],
  exports: [AchievementService],
})
export class AchievementModule {}
