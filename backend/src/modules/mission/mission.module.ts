import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameDataModule } from '../game-data/game-data.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { SeasonModule } from '../season/season.module';
import { MissionController } from './mission.controller';
import { MissionRepository } from './repositories/mission.repository';
import { MissionService } from './mission.service';
import { Mission, MissionSchema } from './schemas/mission.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Mission.name, schema: MissionSchema },
    ]),
    SeasonModule,
    GameDataModule,
    RedisModule,
    LocalizationModule,
  ],
  controllers: [MissionController],
  providers: [MissionService, MissionRepository],
  exports: [MissionService],
})
export class MissionModule {}
