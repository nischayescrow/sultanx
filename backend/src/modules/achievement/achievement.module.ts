import { forwardRef, Module } from '@nestjs/common';
import { AchievementService } from './achievement.service';
import { AchievementController } from './achievement.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Achievement, AchievementSchema } from './schemas/achievement.schema';
import { AchievementRepository } from './repositories/achievement.repository';
import { AchievementProgressModule } from '../achievement-progress/achievement-progress.module';
import { GameDataModule } from '../game-data/game-data.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { UserModule } from '../user/user.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Achievement.name, schema: AchievementSchema },
    ]),
    forwardRef(() => AchievementProgressModule),
    forwardRef(() => GameDataModule),
    GamemodeModule,
    RedisModule,
    LocalizationModule,
    forwardRef(() => UserModule),
  ],
  controllers: [AchievementController],
  providers: [AchievementService, AchievementRepository],
  exports: [AchievementService],
})
export class AchievementModule {}
