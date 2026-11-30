import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MatchModule } from '@/modules/match/match.module';
import { ScoringModule } from '@/modules/scoring/scoring.module';
import { TelemetryModule } from '@/modules/telemetry/telemetry.module';
import { TestAccountLookupModule } from '@/modules/test-account/test-account-lookup.module';
import { AntiCheatValidationService } from './validation.service';
import { AntiCheatFlagRepository } from './repositories/anti-cheat-flag.repository';
import {
  AntiCheatFlag,
  AntiCheatFlagSchema,
} from './schemas/anti-cheat-flag.schema';

/** Match validation + verdicts (P1 T15). Called by settlement (T22). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AntiCheatFlag.name, schema: AntiCheatFlagSchema },
    ]),
    MatchModule,
    TelemetryModule,
    ScoringModule,
    TestAccountLookupModule,
  ],
  providers: [AntiCheatValidationService, AntiCheatFlagRepository],
  // BF34a #12: the admin review module reads and decides flags.
  exports: [AntiCheatValidationService, AntiCheatFlagRepository],
})
export class AntiCheatModule {}
