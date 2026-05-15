import { Module } from '@nestjs/common';
import { LevelProgressService } from './level-progress.service';
import { LevelProgressController } from './level-progress.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  LevelProgress,
  LevelProgressSchema,
} from './schemas/level-progress.schema';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import { RewardTransactionModule } from '../reward-transaction/reward-transaction.module';
import { UserModule } from '../user/user.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LevelProgress.name, schema: LevelProgressSchema },
    ]),
    RewardTransactionModule,
    UserModule
  ],
  controllers: [LevelProgressController],
  providers: [LevelProgressService, LevelProgressRepository],
})
export class LevelProgressModule {}
