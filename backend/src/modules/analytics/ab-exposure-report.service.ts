import { Injectable } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { AnalyticsUserRepository } from './repositories/analytics-user.repository';
import { AB_FALCON_PRICE_EXP } from '@/modules/config/keys/ab.schema';
import {
  buildExposureReport,
  countryCheckOf,
  EX013_COUNTRY_MISMATCH,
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
    const report = buildExposureReport(ab, totals, daily, days);
    // Maulik §84: EX-013 shows its store-country mismatch count.
    const ex013 = report.experiments.find(
      (e) => e.exp_id === AB_FALCON_PRICE_EXP,
    );
    if (ex013) {
      ex013.country_check = countryCheckOf(
        await this.repo.exposureFlagCounts(
          AB_FALCON_PRICE_EXP,
          EX013_COUNTRY_MISMATCH,
        ),
      );
    }
    return report;
  }
}
