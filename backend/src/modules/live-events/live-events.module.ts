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
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { BattlePassModule } from '../battle-pass/battle-pass.module';
import { MissionModule } from '../mission/mission.module';
import {
  LiveEventState,
  LiveEventStateSchema,
} from './schemas/live-event-state.schema';
import { LiveEventStateRepository } from './repositories/live-event-state.repository';
import { LiveEventsService } from './live-events.service';
import { LiveEventsController } from './live-events.controller';
import {
  LIVE_EVENT_PURCHASE,
  PendingM17SetPurchase,
} from './live-events-purchase.port';

/**
 * M24 Live Events. `LIVE_EVENT_PURCHASE` is the M17 seam: bind it to the M17
 * RG purchase adapter when M17 is merged (PendingM17SetPurchase until then).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LiveEventState.name, schema: LiveEventStateSchema },
    ]),
    RemoteConfigModule,
    ClockModule,
    forwardRef(() => WalletModule),
    forwardRef(() => RewardGrantModule),
    AnalyticsModule,
    UserAuthProviderModule,
    AccountPurgeModule,
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => BattlePassModule),
    forwardRef(() => MissionModule),
  ],
  controllers: [LiveEventsController],
  providers: [
    LiveEventStateRepository,
    LiveEventsService,
    { provide: LIVE_EVENT_PURCHASE, useClass: PendingM17SetPurchase },
  ],
  exports: [LiveEventsService],
})
export class LiveEventsModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly liveEvents: LiveEventsService,
  ) {}

  /** Account deletion: this Captain's event rows (ledger/grant rows follow their own rules). */
  onModuleInit() {
    this.purge.register('live-events', ({ userId }) =>
      this.liveEvents.deleteByUserId(userId),
    );
  }
}
