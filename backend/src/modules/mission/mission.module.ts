import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Mission, MissionSchema } from './schemas/mission.schema';
import { MissionRepository } from './repositories/mission.repository';
import { MissionService } from './mission.service';
import { MissionController } from './mission.controller';
import { GameDataModule } from '../gameData/gameData.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Mission.name, schema: MissionSchema }]),
    GameDataModule,
  ],
  controllers: [MissionController],
  providers: [MissionService, MissionRepository],
  exports: [MissionService],
})
export class MissionModule {}
