import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  MissionProgress,
  MissionProgressSchema,
} from './schemas/mission-progress.schema';
import { MissionProgressRepository } from './repositories/mission-progress.repository';
import { MissionProgressService } from './mission-progress.service';
import { MissionProgressController } from './mission-progress.controller';
import { SeasonModule } from '../season/season.module';
import { MissionModule } from '../mission/mission.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MissionProgress.name, schema: MissionProgressSchema },
    ]),
    SeasonModule,
    forwardRef(() => MissionModule),
  ],
  controllers: [MissionProgressController],
  providers: [MissionProgressService, MissionProgressRepository],
  exports: [MissionProgressService, MissionProgressRepository],
})
export class MissionProgressModule {}
