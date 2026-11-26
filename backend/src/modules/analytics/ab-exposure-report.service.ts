import { Injectable } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { AnalyticsUserRepository } from './repositories/analytics-user.repository';
import {
  buildExposureReport,
  exposureDays,
  type ExposureReport,
} from './ab-exposure-report';

/** ADM-33 Live monitor / ADM-35 Results: exposures + SRM per registry experiment. */
@Injectable()
export class AbExposureReportService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly repo: AnalyticsUserRepository,
    private readonly clock: ClockService,
  ) {}

  async report(): Promise<ExposureReport> {
    const ab = await this.config.get('ab');
    const days = exposureDays(this.clock.now());
    const { totals, daily } = await this.repo.exposureCounts(
      ab.experiments.map((e) => e.exp_id),
      new Date(`${days[0]}T00:00:00.000Z`),
    );
    return buildExposureReport(ab, totals, daily, days);
  }
}
