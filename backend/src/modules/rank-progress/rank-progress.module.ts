import { Module } from '@nestjs/common';
import { RankProgressService } from './rank-progress.service';
import { RankProgressController } from './rank-progress.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  RankProgress,
  RankProgressSchema,
} from './schemas/rank-progress.schema';
import { RankProgressRepository } from './repositories/rank-progress.repository';
import { RewardTransactionModule } from '../reward-transaction/reward-transaction.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RankProgress.name, schema: RankProgressSchema },
    ]),
    RewardTransactionModule,
  ],
  controllers: [RankProgressController],
  providers: [RankProgressService, RankProgressRepository],
  exports: [RankProgressService],
})
export class RankProgressModule {}
