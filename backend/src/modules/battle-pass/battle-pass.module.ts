import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RemoteConfigModule } from '../config/config.module';
import { ClockModule } from '../clock/clock.module';
import { WalletModule } from '../wallet/wallet.module';
import { RewardGrantModule } from '../reward-grant/reward-grant.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import {
  BattlePassState,
  BattlePassStateSchema,
} from './schemas/battle-pass-state.schema';
import { BattlePassStateRepository } from './repositories/battle-pass-state.repository';
import { BattlePassService } from './battle-pass.service';
import { BattlePassController } from './battle-pass.controller';
import { BattlePassPayoutSweepJob } from './battle-pass-payout-sweep.job';
import {
  BATTLE_PASS_PURCHASE,
  PendingM17Purchase,
} from './battle-pass-purchase.port';

/**
 * M23 Battle Pass. `BATTLE_PASS_PURCHASE` is the M17 seam: bind it to the
 * M17 RG purchase adapter when M17 is merged (PendingM17Purchase until then).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BattlePassState.name, schema: BattlePassStateSchema },
    ]),
    RemoteConfigModule,
    ClockModule,
    forwardRef(() => WalletModule),
    forwardRef(() => RewardGrantModule),
    AnalyticsModule,
    UserAuthProviderModule,
    AccountPurgeModule,
  ],
  controllers: [BattlePassController],
  providers: [
    BattlePassStateRepository,
    BattlePassService,
    BattlePassPayoutSweepJob,
    { provide: BATTLE_PASS_PURCHASE, useClass: PendingM17Purchase },
  ],
  exports: [BattlePassService],
})
export class BattlePassModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly battlePass: BattlePassService,
  ) {}

  /** Account deletion: this Captain's pass rows (the BPXP ledger rows follow the ledger rule). */
  onModuleInit() {
    this.purge.register('battle-pass', ({ userId }) =>
      this.battlePass.deleteByUserId(userId),
    );
  }
}
