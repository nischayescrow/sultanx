import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MissionProgressService } from './mission-progress.service';
import { MissionProgressRepository } from './repositories/mission-progress.repository';
import {
  MissionProgress,
  MissionProgressSchema,
} from './schemas/mission-progress.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MissionProgress.name, schema: MissionProgressSchema },
    ]),
  ],
  providers: [MissionProgressService, MissionProgressRepository],
  exports: [MissionProgressService],
})
export class MissionProgressModule {}
