import { forwardRef, Module } from '@nestjs/common';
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
import { PlayerlevelModule } from '../playerlevel/playerlevel.module';
import { RewardModule } from '../gameData/gameData.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LevelProgress.name, schema: LevelProgressSchema },
    ]),
    RewardTransactionModule,
    forwardRef(() => UserModule),
    PlayerlevelModule,
    RewardModule,
    RewardTransactionModule,
  ],
  controllers: [LevelProgressController],
  providers: [LevelProgressService, LevelProgressRepository],
  exports: [LevelProgressService],
})
export class LevelProgressModule {}
