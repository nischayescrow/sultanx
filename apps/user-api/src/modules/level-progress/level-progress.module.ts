import { forwardRef, Module } from '@nestjs/common';
import { LevelProgressService } from './level-progress.service';
import { LevelProgressController } from './level-progress.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  LevelProgress,
  LevelProgressSchema,
} from './schemas/level-progress.schema';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import { UserModule } from '../user/user.module';
import { PlayerlevelModule } from '../playerlevel/playerlevel.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';
import { GameDataModule } from '../gameData/gameData.module';
import { QueueModule } from '../queue/queue.module';
import { RewardGrantModule } from '../reward-grant/reward-grant.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LevelProgress.name, schema: LevelProgressSchema },
    ]),
    forwardRef(() => UserModule),
    PlayerlevelModule,
    GameDataModule,
    GameDataTrxnModule,
    QueueModule,
    forwardRef(() => RewardGrantModule),
  ],
  controllers: [LevelProgressController],
  providers: [LevelProgressService, LevelProgressRepository],
  exports: [LevelProgressService],
})
export class LevelProgressModule {}
