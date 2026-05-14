import { forwardRef, Module } from '@nestjs/common';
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
import { RewardModule } from '../reward/reward.module';
import { RewardItem } from '../reward-item/schemas/reward-item.schema';
import { RewardItemModule } from '../reward-item/reward-item.module';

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
    RewardModule,
    RewardItemModule,
  ],
  controllers: [AchievementProgressController],
  providers: [AchievementProgressService, AchmtProgressRepository],
  exports: [AchievementProgressService],
})
export class AchievementProgressModule {}
