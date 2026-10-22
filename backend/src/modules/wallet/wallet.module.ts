import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from '../user/user.module';
import { ClockModule } from '../clock/clock.module';
import { RemoteConfigModule } from '../config/config.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { WalletService } from './wallet.service';
import { WalletController } from './wallet.controller';
import { WalletAdminController } from './wallet-admin.controller';
import { WalletTransactionRepository } from './repositories/wallet-transaction.repository';
import { DailyCounterRepository } from './repositories/daily-counter.repository';
import {
  WalletTransaction,
  WalletTransactionSchema,
} from './schemas/wallet-transaction.schema';
import {
  DailyCounter,
  DailyCounterSchema,
} from './schemas/daily-counter.schema';

/** Unified ledger (RC, RG, LXP, RXP, BPXP) and the player wallet API. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: WalletTransaction.name, schema: WalletTransactionSchema },
      { name: DailyCounter.name, schema: DailyCounterSchema },
    ]),
    forwardRef(() => UserModule),
    ClockModule,
    RemoteConfigModule,
    AnalyticsModule,
  ],
  controllers: [WalletController, WalletAdminController],
  providers: [
    WalletService,
    WalletTransactionRepository,
    DailyCounterRepository,
  ],
  exports: [WalletService],
})
export class WalletModule {}
