import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RankProgressService } from './rank-progress.service';
import { RankProgressRepository } from './repositories/rank-progress.repository';
import {
  RankProgress,
  RankProgressSchema,
} from './schemas/rank-progress.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RankProgress.name, schema: RankProgressSchema },
    ]),
  ],
  providers: [RankProgressService, RankProgressRepository],
  exports: [RankProgressService],
})
export class RankProgressModule {}
