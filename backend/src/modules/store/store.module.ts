import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Store, StoreSchema } from './schemas/store.schema';
import { StoreService } from './store.service';
import { StoreController } from './store.controller';
import { StoreRepository } from './repositories/store.repository';
import { GameDataModule } from '../gameData/gameData.module';
import { RedisModule } from '../redis/redis.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { RemoteConfigModule } from '../config/config.module';
import { WalletModule } from '../wallet/wallet.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { CarConfigModule } from '../car-config/car-config.module';
import { CarModule } from '../car/car.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { UserModule } from '../user/user.module';
import { StoreFrontDataModule } from './store-front-data.module';
import { StoreFrontRepository } from './repositories/store-front.repository';
import { StoreContextService } from './front/store-context.service';
import { StoreFrontService } from './front/store-front.service';
import { StoreDealsAdminService } from './front/store-deals-admin.service';
import { StoreRetroAdminService } from './front/store-retro-admin.service';
import { StoreGrantService } from './purchase/store-grant.service';
import { StorePurchaseService } from './purchase/store-purchase.service';
import { M17BattlePassPurchase } from './purchase/battle-pass-purchase.adapter';
import { StoreFrontController } from './store-front.controller';
import { StoreRentalJob } from './rental/store-rental.job';
import { TimedCarService } from './rental/timed-car.service';
import { StoreRentService } from './rental/store-rent.service';
import { StoreTestDriveService } from './rental/store-test-drive.service';
import { NotifModule } from '../notif/notif.module';
import {
  WishlistNotice,
  WishlistNoticeSchema,
} from './schemas/wishlist-notice.schema';
import { WishlistNoticeService } from './front/wishlist-notice.service';
import { DropPushTimingService } from './front/drop-push-timing.service';
import { RedropNoticeService } from './front/redrop-notice.service';
import { ClockModule } from '../clock/clock.module';
import { PlaySessionModule } from '../play-session/play-session.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';

/**
 * Store: the legacy `/store/list` (kept) and M17 · Store front and RC/RG
 * spend (STO-01…05, 09…13, 18, 19, 28–30; P6.7–P6.11, P6.15). Exports the
 * purchase pipeline for M23 Battle Pass (`M17BattlePassPurchase`) and M24.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Store.name, schema: StoreSchema },
      // M22 NT-012 wishlist notice state + the ECO-05e/f/g card
      { name: WishlistNotice.name, schema: WishlistNoticeSchema },
    ]),
    GameDataModule,
    GameSettingModule,
    forwardRef(() => RedisModule),
    RemoteConfigModule,
    StoreFrontDataModule,
    forwardRef(() => WalletModule),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => CarConfigModule),
    forwardRef(() => CarModule),
    forwardRef(() => DailyRewardModule),
    // AdminGuard (live-ops routes) reads the staff role.
    forwardRef(() => UserModule),
    AnalyticsModule,
    AccountPurgeModule,
    ClockModule,
    // G07: NT-015 rental notice (Inbox + push)
    forwardRef(() => NotifModule),
    // TC-827: guests sign up before any RG spend (Authentication #5).
    UserAuthProviderModule,
    // BF53 TC-123: NT-014 waits for the next play session.
    forwardRef(() => PlaySessionModule),
  ],
  controllers: [StoreController, StoreFrontController],
  providers: [
    StoreService,
    StoreRepository,
    StoreContextService,
    StoreFrontService,
    StoreDealsAdminService,
    StoreRetroAdminService,
    StoreGrantService,
    StorePurchaseService,
    M17BattlePassPurchase,
    StoreRentalJob,
    TimedCarService,
    StoreRentService,
    StoreTestDriveService,
    WishlistNoticeService,
    // BF26 EX-011: NT-010 at each country's store golive (Maulik §89 #1)
    DropPushTimingService,
    // BF18: NT-013 'Your vote won' (minute sweep)
    RedropNoticeService,
  ],
  // StoreGrantService: M24 Event Sets grant their items inside spend()'s apply (one transaction; Kanak §34)
  exports: [
    StoreService,
    StorePurchaseService,
    StoreGrantService,
    M17BattlePassPurchase,
    // M19: VIP member cars go in / out like timed cars (source `vip`).
    TimedCarService,
    // M26 ADM-02 Overview: rest + coverage queue counts.
    StoreRetroAdminService,
    // M26c ADM-15c: a live deal on an item holds its approved price change until the deal ends.
    StoreContextService,
  ],
})
export class StoreModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly repo: StoreFrontRepository,
    private readonly wishNotices: WishlistNoticeService,
  ) {}

  /** Account deletion: wishlist, views, votes, rentals, test drives (orders stay with the ledger, Legal #3). */
  onModuleInit() {
    // M22: plus the NT-012 wishlist notice state (same step id, never renamed)
    this.purge.register('store', ({ userId }) =>
      Promise.all([
        this.repo.deleteByUserId(userId),
        this.wishNotices.deleteByUserId(userId),
      ]),
    );
  }
}
