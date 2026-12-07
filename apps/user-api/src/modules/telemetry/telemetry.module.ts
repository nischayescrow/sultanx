import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { MatchModule } from '@/modules/match/match.module';
import { TelemetryController } from './telemetry.controller';
import { TelemetryService } from './telemetry.service';
import { TelemetryGzipHook } from './telemetry-gzip.hook';
import { MatchTelemetryRepository } from './repositories/match-telemetry.repository';
import {
  MatchTelemetry,
  MatchTelemetrySchema,
} from './schemas/match-telemetry.schema';

/** Match telemetry ingest + storage (P1 T14). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchTelemetry.name, schema: MatchTelemetrySchema },
    ]),
    ClockModule,
    MatchModule,
  ],
  controllers: [TelemetryController],
  providers: [TelemetryService, TelemetryGzipHook, MatchTelemetryRepository],
  exports: [TelemetryService, MatchTelemetryRepository],
})
export class TelemetryModule {}
