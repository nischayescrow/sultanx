import { Module } from '@nestjs/common';
import { ClockModule } from '@/modules/clock/clock.module';
import { ServerAnalyticsService } from './server-analytics.service';

/** Server-side analytics events (P8.5); transport still open (P8.5.3.1). */
@Module({
  imports: [ClockModule],
  providers: [ServerAnalyticsService],
  exports: [ServerAnalyticsService],
})
export class AnalyticsModule {}
