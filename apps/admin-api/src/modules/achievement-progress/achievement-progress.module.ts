import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RedisModule } from '../redis/redis.module';
import { UserModule } from '../user/user.module';
import { AchievementProgressController } from './achievement-progress.controller';
import { AchievementProgressService } from './achievement-progress.service';
import { AchievementProgressRepository } from './repositories/achievement-progress.repository';
import {
  AchievementProgress,
  AchievementProgressSchema,
} from './schemas/achievement-progress.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AchievementProgress.name, schema: AchievementProgressSchema },
    ]),
    forwardRef(() => UserModule),
    RedisModule,
  ],
  controllers: [AchievementProgressController],
  providers: [AchievementProgressService, AchievementProgressRepository],
  exports: [AchievementProgressService],
})
export class AchievementProgressModule {}
