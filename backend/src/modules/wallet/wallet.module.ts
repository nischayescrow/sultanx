import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from '../user/user.module';
import { ClockModule } from '../clock/clock.module';
import { RemoteConfigModule } from '../config/config.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { WalletService } from './wallet.service';
import { WalletController } from './wallet.controller';
import { WalletAdminController } from './wallet-admin.controller';
import { WeeklyIncomeController } from './weekly-income.controller';
import { WeeklyIncomeService } from './weekly-income.service';
import { WalletTransactionRepository } from './repositories/wallet-transaction.repository';
import { DailyCounterRepository } from './repositories/daily-counter.repository';
import {
  WalletTransaction,
  WalletTransactionSchema,
} from './schemas/wallet-transaction.schema';
import {
  WeeklyIncomeSeen,
  WeeklyIncomeSeenSchema,
} from './schemas/weekly-income-seen.schema';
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
      { name: WeeklyIncomeSeen.name, schema: WeeklyIncomeSeenSchema },
    ]),
    forwardRef(() => UserModule),
    ClockModule,
    RemoteConfigModule,
    AnalyticsModule,
  ],
  controllers: [
    WalletController,
    WalletAdminController,
    WeeklyIncomeController,
  ],
  providers: [
    WalletService,
    WeeklyIncomeService,
    WalletTransactionRepository,
    DailyCounterRepository,
  ],
  exports: [WalletService, WeeklyIncomeService],
})
export class WalletModule {}
