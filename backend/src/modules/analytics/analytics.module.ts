import { Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { AccountPurgeModule } from '@/modules/account-purge/account-purge.module';
import { AccountPurgeRegistry } from '@/modules/account-purge/account-purge.registry';
import { ServerAnalyticsService } from './server-analytics.service';
import { AnalyticsIdentityService } from './analytics-identity.service';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsUserRepository } from './repositories/analytics-user.repository';
import {
  AnalyticsUser,
  AnalyticsUserSchema,
} from './schemas/analytics-user.schema';
import { readAnalyticsSinkConfig } from './ga4/ga4-config';
import {
  ANALYTICS_SINK_CONFIG,
  fetchGa4Http,
  GA4_HTTP,
  Ga4Transport,
} from './ga4/ga4.transport';

/**
 * Server-side analytics events (P8.5) and, since M25, their transport to
 * GA4 (Measurement Protocol; `ANALYTICS_SINK=ga4`) with the client's GA4
 * instance ID (`POST /analytics/client`).
 */
@Module({
  imports: [
    ClockModule,
    AccountPurgeModule,
    MongooseModule.forFeature([
      { name: AnalyticsUser.name, schema: AnalyticsUserSchema },
    ]),
  ],
  controllers: [AnalyticsController],
  providers: [
    ServerAnalyticsService,
    AnalyticsIdentityService,
    AnalyticsUserRepository,
    Ga4Transport,
    {
      provide: ANALYTICS_SINK_CONFIG,
      useFactory: () => readAnalyticsSinkConfig(process.env),
    },
    { provide: GA4_HTTP, useValue: fetchGa4Http },
  ],
  exports: [ServerAnalyticsService, AnalyticsIdentityService],
})
export class AnalyticsModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly identity: AnalyticsIdentityService,
  ) {}

  /** Account deletion: the GA4 instance IDs and install attribution. */
  onModuleInit(): void {
    this.purge.register('analytics', ({ userId }) =>
      this.identity.deleteByUserId(userId),
    );
  }
}
