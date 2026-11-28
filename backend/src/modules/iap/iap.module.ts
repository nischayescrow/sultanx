import { TestAccountLookupModule } from '../test-account/test-account-lookup.module';
import { forwardRef, Logger, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RemoteConfigModule } from '../config/config.module';
import { WalletModule } from '../wallet/wallet.module';
import { UserModule } from '../user/user.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';
import { InboxModule } from '../inbox/inbox.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { RedisModule } from '../redis/redis.module';
import { ClockModule } from '../clock/clock.module';
import { NotifModule } from '../notif/notif.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { CarConfigModule } from '../car-config/car-config.module';
import { StoreModule } from '../store/store.module';
import { IapController } from './iap.controller';
import { IapService } from './iap.service';
import { IapRtdnService } from './iap-rtdn.service';
import { IapVoidedJob } from './iap-voided.job';
import { SubscriptionController } from './subscription.controller';
import { SubscriptionService } from './subscription.service';
import { SubscriptionRewardService } from './subscription-reward.service';
import { SubscriptionJob } from './subscription.job';
import { VIP_MEMBERSHIP } from '../player-inventory/vip-membership';
import {
  Subscription,
  SubscriptionCard,
  SubscriptionCardSchema,
  SubscriptionSchema,
} from './schemas/subscription.schema';
import {
  SubscriptionCardRepository,
  SubscriptionRepository,
} from './repositories/subscription.repository';
import { IapPurchase, IapPurchaseSchema } from './schemas/iap-purchase.schema';
import {
  IapRtdnEvent,
  IapRtdnEventSchema,
} from './schemas/iap-rtdn-event.schema';
import {
  IapReviewFlag,
  IapReviewFlagSchema,
} from './schemas/iap-review-flag.schema';
import { IapPurchaseRepository } from './repositories/iap-purchase.repository';
import { IapRtdnEventRepository } from './repositories/iap-rtdn-event.repository';
import { IapReviewFlagRepository } from './repositories/iap-review-flag.repository';
import { RECEIPT_VALIDATOR } from './validators/receipt-validator';
import { createReceiptValidator } from './validators/validator.factory';
import { AbHooksModule } from '../ab-hooks/ab-hooks.module';

/**
 * M18 · Payments: IAP, RG packs (P6.16–P6.17). Bundles and the Starter Pack
 * are paused for launch. M19 · Subscriptions: Falcon Vault, Royal Vault,
 * Sultan's VIP Circle (SubscriptionService). Purchase records stay with
 * the ledger on account deletion (Legal #3), so there is no purge step.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: IapPurchase.name, schema: IapPurchaseSchema },
      { name: IapRtdnEvent.name, schema: IapRtdnEventSchema },
      { name: IapReviewFlag.name, schema: IapReviewFlagSchema },
      { name: Subscription.name, schema: SubscriptionSchema },
      { name: SubscriptionCard.name, schema: SubscriptionCardSchema },
    ]),
    RemoteConfigModule,
    forwardRef(() => WalletModule),
    forwardRef(() => UserModule),
    UserAuthProviderModule,
    InboxModule,
    AnalyticsModule,
    forwardRef(() => RedisModule),
    ClockModule,
    forwardRef(() => NotifModule),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => CarConfigModule),
    forwardRef(() => StoreModule),
    // BF16: EX-013 Falcon Vault price arm.
    AbHooksModule,
    // M26d: real purchases are refused on test accounts.
    TestAccountLookupModule,
  ],
  controllers: [IapController, SubscriptionController],
  providers: [
    IapService,
    IapRtdnService,
    IapVoidedJob,
    IapPurchaseRepository,
    IapRtdnEventRepository,
    IapReviewFlagRepository,
    SubscriptionService,
    // M19: VipStatusService (Garage, plate window) reads membership through this token.
    { provide: VIP_MEMBERSHIP, useExisting: SubscriptionService },
    SubscriptionRewardService,
    SubscriptionJob,
    SubscriptionRepository,
    SubscriptionCardRepository,
    {
      // IAP_VALIDATOR=fake (local / tests) is refused outside NODE_ENV
      // development / test: the server does not start (fail closed).
      provide: RECEIPT_VALIDATOR,
      useFactory: () => {
        const validator = createReceiptValidator(process.env);
        if (validator.name === 'fake') {
          new Logger(IapModule.name).warn(
            'IAP_VALIDATOR=fake: made-up purchase tokens are accepted (local / tests only)',
          );
        }
        return validator;
      },
    },
  ],
  exports: [IapService, SubscriptionService],
})
export class IapModule {}
