import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AnalyticsModule } from '../analytics/analytics.module';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewSeasonScoreModule } from '../crew-season-score/crew-season-score.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { RewardGrantModule } from '../reward-grant/reward-grant.module';
import { TestAccountLookupModule } from '../test-account/test-account-lookup.module';
import { User, UserSchema } from '../user/schemas/user.schema';
import { UserModule } from '../user/user.module';
import { WalletModule } from '../wallet/wallet.module';
import { QaTestAccountController } from './qa-test-account.controller';
import { QaTestAccountService } from './qa-test-account.service';
import { WalletCreditAliasController } from './wallet-credit-alias.controller';

/**
 * BF9 §39 + M26d: test accounts and gifts (every environment), "grant all"
 * (dev / staging only), and the deprecated `wallet/admin/credit` alias (§87.3).
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
    // AdminGuard needs UserService.
    forwardRef(() => UserModule),
    forwardRef(() => PlayerInventoryModule),
    TestAccountLookupModule,
    forwardRef(() => WalletModule),
    forwardRef(() => RewardGrantModule),
    forwardRef(() => LeaderboardModule),
    forwardRef(() => AnalyticsModule),
    forwardRef(() => CrewMemberModule),
    forwardRef(() => CrewSeasonScoreModule),
  ],
  controllers: [QaTestAccountController, WalletCreditAliasController],
  providers: [QaTestAccountService],
})
export class QaTestAccountModule {}
