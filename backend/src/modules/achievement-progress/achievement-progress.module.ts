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

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AchievementProgress.name, schema: AchievementProgressSchema },
    ]),
    AchievementModule,
    forwardRef(() => UserModule),
    GamemodeModule,
  ],
  controllers: [AchievementProgressController],
  providers: [AchievementProgressService, AchmtProgressRepository],
  exports: [AchievementProgressService],
})
export class AchievementProgressModule {}
