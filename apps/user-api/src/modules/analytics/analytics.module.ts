import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { AccountPurgeModule } from '@/modules/account-purge/account-purge.module';
import { AccountPurgeRegistry } from '@/modules/account-purge/account-purge.registry';
import { User, UserSchema } from '@/modules/user/schemas/user.schema';
import { UserModule } from '@/modules/user/user.module';
import { ServerAnalyticsService } from './server-analytics.service';
import { AnalyticsIdentityService } from './analytics-identity.service';
import { AnalyticsExposureService } from './analytics-exposure.service';
import { AnalyticsController } from './analytics.controller';
import { AbExposureReportService } from './ab-exposure-report.service';
import { AbClientExposureService } from './ab-client-exposure.service';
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
    // `analytics_attribution` (utm_source → ua_source).
    RemoteConfigModule,
    AccountPurgeModule,
    // AdminGuard (ADM-33 / 35 staff read).
    forwardRef(() => UserModule),
    MongooseModule.forFeature([
      { name: AnalyticsUser.name, schema: AnalyticsUserSchema },
      // Read only: the test flag (Analytics #34).
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [AnalyticsController],
  providers: [
    ServerAnalyticsService,
    AnalyticsIdentityService,
    AnalyticsExposureService,
    AbExposureReportService,
    AbClientExposureService,
    AnalyticsUserRepository,
    Ga4Transport,
    {
      provide: ANALYTICS_SINK_CONFIG,
      useFactory: () => readAnalyticsSinkConfig(process.env),
    },
    { provide: GA4_HTTP, useValue: fetchGa4Http },
  ],
  exports: [
    ServerAnalyticsService,
    AnalyticsIdentityService,
    AnalyticsExposureService,
  ],
})
export class AnalyticsModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly identity: AnalyticsIdentityService,
    private readonly ga4: Ga4Transport,
  ) {}

  /**
   * Account deletion: the GA4 instance IDs, install attribution and
   * experiment exposures (one row), and the Captain's queued GA4 events
   * (Nischay Q4). The crew step runs earlier: its EV-025 crew_leave /
   * crew_disband (source `account_deletion`, Ashish FINAL 2026-12-08) are
   * sent first, while the instance ID still exists.
   */
  onModuleInit(): void {
    this.purge.register('analytics', async ({ userId }) => {
      await this.ga4.sendDeletionEvents(userId);
      this.ga4.dropUser(userId);
      return this.identity.deleteByUserId(userId);
    });
  }
}
