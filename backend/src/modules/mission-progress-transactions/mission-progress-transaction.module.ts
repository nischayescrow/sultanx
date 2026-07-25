import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  MissionProgressTransaction,
  MissionProgressTransactionSchema,
} from './schemas/mission-progress-transaction.schema';
import { MissionProgressTransactionRepository } from './repositories/mission-progress-transaction.repository';
import { MissionProgressTransactionService } from './mission-progress-transaction.service';
// FUTURE: re-enable with AppModule when transaction APIs resume
// import { MissionProgressTransactionController } from './mission-progress-transaction.controller';
import { MissionProgressModule } from '../mission-progress/mission-progress.module';
import { MissionModule } from '../mission/mission.module';
import { GameDataModule } from '../gameData/gameData.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';

/**
 * Isolated for now — not registered in AppModule.
 * Re-enable AppModule import + controller when battle-pass work resumes.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: MissionProgressTransaction.name,
        schema: MissionProgressTransactionSchema,
      },
    ]),
    MissionProgressModule,
    MissionModule,
    GameDataModule,
    GameDataTrxnModule,
  ],
  // controllers: [MissionProgressTransactionController],
  providers: [
    MissionProgressTransactionService,
    MissionProgressTransactionRepository,
  ],
  exports: [MissionProgressTransactionService],
})
export class MissionProgressTransactionModule {}
