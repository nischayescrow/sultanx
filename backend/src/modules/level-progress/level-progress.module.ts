import { Module } from '@nestjs/common';
import { LevelProgressService } from './level-progress.service';
import { LevelProgressController } from './level-progress.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  LevelProgress,
  LevelProgressSchema,
} from './schemas/level-progress.schema';
import { LevelProgressRepository } from './repositories/level-progress.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LevelProgress.name, schema: LevelProgressSchema },
    ]),
  ],
  controllers: [LevelProgressController],
  providers: [LevelProgressService, LevelProgressRepository],
})
export class LevelProgressModule {}
