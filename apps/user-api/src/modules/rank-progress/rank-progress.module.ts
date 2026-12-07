import { Module } from '@nestjs/common';
import { RankProgressService } from './rank-progress.service';
import { MongooseModule } from '@nestjs/mongoose';
import {
  RankProgress,
  RankProgressSchema,
} from './schemas/rank-progress.schema';
import { RankProgressRepository } from './repositories/rank-progress.repository';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RankProgress.name, schema: RankProgressSchema },
    ]),
    GameDataTrxnModule,
  ],
  providers: [RankProgressService, RankProgressRepository],
  exports: [RankProgressService],
})
export class RankProgressModule {}
