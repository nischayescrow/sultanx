import { Injectable, Logger } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import type {
  ServerAnalyticsEvent,
  ServerAnalyticsSink,
} from './types/analytics-event.types';

/**
 * Emit point for server-side analytics events (P8.5). The GA4/BigQuery
 * transport is still open (P8.5.3.1), so events go to the log as one JSON
 * line (`[analytics] {...}`) and to any sink registered with `registerSink`.
 * Emitting never throws into the caller.
 */
@Injectable()
export class ServerAnalyticsService {
  private readonly logger = new Logger('ServerAnalytics');
  private readonly sinks = new Set<ServerAnalyticsSink>();

  constructor(private readonly clock: ClockService) {}

  registerSink(sink: ServerAnalyticsSink): () => void {
    this.sinks.add(sink);
    return () => this.sinks.delete(sink);
  }

  emit(event: ServerAnalyticsEvent): void {
    const record = { ...event, at: this.clock.now().toISOString() };
    this.logger.log(`[analytics] ${JSON.stringify(record)}`);
    for (const sink of this.sinks) {
      try {
        void Promise.resolve(sink(record)).catch((err: unknown) =>
          this.logger.warn(`Analytics sink failed: ${String(err)}`),
        );
      } catch (err) {
        this.logger.warn(`Analytics sink failed: ${String(err)}`);
      }
    }
  }
}
