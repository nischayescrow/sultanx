import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RemoteConfigModule } from '../config/config.module';
import { ClockModule } from '../clock/clock.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { User, UserSchema } from '../user/schemas/user.schema';
import { AbHooksService } from './ab-hooks.service';
import { AbExclusionsService } from './ab-exclusions.service';
import {
  AntiCheatFlag,
  AntiCheatFlagSchema,
} from '../anti-cheat/schemas/anti-cheat-flag.schema';
import { Match, MatchSchema } from '../match/schemas/match.schema';
import {
  Suspension,
  SuspensionSchema,
} from '../support/schemas/suspension.schema';

/** BF16: server-side A/B arms (EX-006 / 007 / 013) for M04, MF5 and M19. */
@Module({
  imports: [
    RemoteConfigModule,
    ClockModule,
    forwardRef(() => AnalyticsModule),
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      // EX-007 "cheat-flagged" exclusion (read only).
      { name: AntiCheatFlag.name, schema: AntiCheatFlagSchema },
      { name: Match.name, schema: MatchSchema },
      { name: Suspension.name, schema: SuspensionSchema },
    ]),
  ],
  providers: [AbHooksService, AbExclusionsService],
  // BF26 EX-005 reuses the cheat-flagged exclusion in matchmaking.
  exports: [AbHooksService, AbExclusionsService],
})
export class AbHooksModule {}
