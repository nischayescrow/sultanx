import { Module } from '@nestjs/common';
import { AchievementService } from './achievement.service';
import { AchievementController } from './achievement.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Achievement, AchievementSchema } from './schemas/achievement.schema';
import { AchievementRepository } from './repositories/achievement.repository';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { RewardModule } from '../reward/reward.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Achievement.name, schema: AchievementSchema },
    ]),
    GamemodeModule,
    RewardModule,
    RedisModule,
    LocalizationModule,
  ],
  controllers: [AchievementController],
  providers: [AchievementService, AchievementRepository],
})
export class AchievementModule {}
