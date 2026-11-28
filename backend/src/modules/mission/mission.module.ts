import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Mission, MissionSchema } from './schemas/mission.schema';
import { MissionRepository } from './repositories/mission.repository';
import { MissionService } from './mission.service';
import { MissionController } from './mission.controller';
import { MissionBoardService } from './mission-board.service';
import { RemoteConfigModule } from '../config/config.module';
import { MissionEvaluatorService } from './mission-evaluator.service';
import { GameDataModule } from '../gameData/gameData.module';
import { SeasonModule } from '../season/season.module';
import { MissionProgressModule } from '../mission-progress/mission-progress.module';
import { MissionProgressTransactionModule } from '../mission-progress-transactions/mission-progress-transaction.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { UserModule } from '../user/user.module';
import { BattlePassModule } from '../battle-pass/battle-pass.module';
import { AbHooksModule } from '../ab-hooks/ab-hooks.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { MissionAssignedService } from './mission-assigned.service';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Mission.name, schema: MissionSchema }]),
    GameDataModule,
    SeasonModule,
    forwardRef(() => MissionProgressModule),
    LocalizationModule,
    GameSettingModule,
    forwardRef(() => MissionProgressTransactionModule),
    forwardRef(() => UserModule),
    RemoteConfigModule,
    forwardRef(() => BattlePassModule),
    // BF16: EX-007 daily mission RC arm.
    AbHooksModule,
    // BF16 (Maulik §86): EV-010 assigned.
    forwardRef(() => AnalyticsModule),
  ],
  controllers: [MissionController],
  providers: [
    MissionService,
    MissionRepository,
    MissionBoardService,
    MissionEvaluatorService,
    MissionAssignedService,
  ],
  exports: [MissionService, MissionBoardService, MissionEvaluatorService],
})
export class MissionModule {}
