import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerRecordController } from './player-record.controller';
import { PlayerRecordService } from './player-record.service';
import { UserModule } from '../user/user.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';
import { WalletModule } from '../wallet/wallet.module';
import { RenameCardCreditsModule } from '../rename-card/rename-card-credits.module';
import { SettingsModule } from '../settings/settings.module';
import { PlayerReportModule } from '../player-report/player-report.module';
import { ClockModule } from '../clock/clock.module';
import {
  IapPurchase,
  IapPurchaseSchema,
} from '../iap/schemas/iap-purchase.schema';
import {
  IapReviewFlag,
  IapReviewFlagSchema,
} from '../iap/schemas/iap-review-flag.schema';
import {
  Subscription,
  SubscriptionSchema,
} from '../iap/schemas/subscription.schema';
import {
  PlaySession,
  PlaySessionSchema,
} from '../play-session/schemas/play-session.schema';
import {
  DeviceToken,
  DeviceTokenSchema,
} from '../notif/schemas/device-token.schema';

/**
 * BF34a #10 + NEW-9 · Support's Player record (ADM-17a/17b). A leaf module:
 * nothing imports it. The IAP, play session and push token models are read
 * only here (their own modules write them).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: IapPurchase.name, schema: IapPurchaseSchema },
      { name: IapReviewFlag.name, schema: IapReviewFlagSchema },
      { name: Subscription.name, schema: SubscriptionSchema },
      { name: PlaySession.name, schema: PlaySessionSchema },
      { name: DeviceToken.name, schema: DeviceTokenSchema },
    ]),
    forwardRef(() => UserModule),
    UserAuthProviderModule,
    forwardRef(() => WalletModule),
    RenameCardCreditsModule,
    forwardRef(() => SettingsModule),
    forwardRef(() => PlayerReportModule),
    ClockModule,
  ],
  controllers: [PlayerRecordController],
  providers: [PlayerRecordService],
})
export class PlayerRecordModule {}
