import { Module, OnModuleInit, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import {
  MissionProgressTransaction,
  MissionProgressTransactionSchema,
} from './schemas/mission-progress-transaction.schema';
import { MissionProgressTransactionRepository } from './repositories/mission-progress-transaction.repository';
import { MissionProgressTransactionService } from './mission-progress-transaction.service';
import { MissionProgressModule } from '../mission-progress/mission-progress.module';
import { MissionModule } from '../mission/mission.module';
import { GameDataModule } from '../gameData/gameData.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { BattlePassModule } from '../battle-pass/battle-pass.module';
import { RewardGrantModule } from '../reward-grant/reward-grant.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: MissionProgressTransaction.name,
        schema: MissionProgressTransactionSchema,
      },
    ]),
    MissionProgressModule,
    forwardRef(() => MissionModule),
    GameDataModule,
    GameDataTrxnModule,
    LocalizationModule,
    GameSettingModule,
    AccountPurgeModule,
    forwardRef(() => BattlePassModule),
    // BF16: the claim pays the mission RC table (MissionRewardService).
    forwardRef(() => RewardGrantModule),
  ],
  providers: [
    MissionProgressTransactionService,
    MissionProgressTransactionRepository,
  ],
  exports: [MissionProgressTransactionService],
})
export class MissionProgressTransactionModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly missionTrxnService: MissionProgressTransactionService,
  ) {}

  onModuleInit() {
    this.purge.register('mission-trxn', ({ userId }) =>
      this.missionTrxnService.deleteByUserId(userId),
    );
  }
}
