import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LevelProgressService } from './level-progress.service';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import {
  LevelProgress,
  LevelProgressSchema,
} from './schemas/level-progress.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LevelProgress.name, schema: LevelProgressSchema },
    ]),
  ],
  providers: [LevelProgressService, LevelProgressRepository],
  exports: [LevelProgressService],
})
export class LevelProgressModule {}
