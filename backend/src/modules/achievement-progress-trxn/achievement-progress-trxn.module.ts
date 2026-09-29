import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  AchievementProgressTrxn,
  AchievementProgressTrxnSchema,
} from './schemas/achievement-progress-trxn.schema';
import { AchievementProgressTrxnRepository } from './repositories/achievement-progress-trxn.repository';
import { AchievementProgressTrxnService } from './achievement-progress-trxn.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: AchievementProgressTrxn.name,
        schema: AchievementProgressTrxnSchema,
      },
    ]),
  ],
  providers: [AchievementProgressTrxnService, AchievementProgressTrxnRepository],
  exports: [AchievementProgressTrxnService],
})
export class AchievementProgressTrxnModule {}
