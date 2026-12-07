import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { LeaderboardModule } from '@/modules/leaderboard/leaderboard.module';
import { ScoringModule } from '@/modules/scoring/scoring.module';
import { UserModule } from '@/modules/user/user.module';
import { BotService } from './bot.service';
import { BotAccountRepository } from './repositories/bot-account.repository';
import { BotAccount, BotAccountSchema } from './schemas/bot-account.schema';

/** Permanent bot accounts + server-authored bot traces (P1 T16). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BotAccount.name, schema: BotAccountSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    ScoringModule,
    forwardRef(() => UserModule),
    forwardRef(() => LeaderboardModule),
  ],
  providers: [BotService, BotAccountRepository],
  exports: [BotService],
})
export class BotModule {}
