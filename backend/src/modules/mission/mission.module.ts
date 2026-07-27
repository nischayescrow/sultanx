import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Mission, MissionSchema } from './schemas/mission.schema';
import { MissionRepository } from './repositories/mission.repository';
import { MissionService } from './mission.service';
// FUTURE: re-enable with AppModule when mission APIs resume
// import { MissionController } from './mission.controller';
import { GameDataModule } from '../gameData/gameData.module';
import { SeasonModule } from '../season/season.module';

/**
 * Isolated for now — not registered in AppModule.
 * Re-enable AppModule import + controller when battle-pass work resumes.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Mission.name, schema: MissionSchema }]),
    GameDataModule,
    SeasonModule,
  ],
  // controllers: [MissionController],
  providers: [MissionService, MissionRepository],
  exports: [MissionService],
})
export class MissionModule {}
