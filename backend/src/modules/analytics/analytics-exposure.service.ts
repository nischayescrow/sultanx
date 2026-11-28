import { Injectable, Logger } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { AnalyticsIdentityService } from './analytics-identity.service';
import { AnalyticsUserRepository } from './repositories/analytics-user.repository';
import { ServerAnalyticsService } from './server-analytics.service';

/**
 * EV-039 `experiment_exposure` (AB Testing › Architecture "Exposure logger"):
 * exactly once per Captain per experiment, called by the experiment's hook
 * at its exposure point (never at assignment). The hook calls this only with
 * a variant it read from a live registry: a config-fetch failure means no
 * variant and so no exposure.
 */
@Injectable()
export class AnalyticsExposureService {
  private readonly logger = new Logger(AnalyticsExposureService.name);

  constructor(
    private readonly repo: AnalyticsUserRepository,
    private readonly identity: AnalyticsIdentityService,
    private readonly analytics: ServerAnalyticsService,
    private readonly clock: ClockService,
  ) {}

  /**
   * BF16: the variant this Captain was exposed to in `expId`, or null (none,
   * or the read failed). Never throws.
   */
  async exposureOf(userId: string, expId: string): Promise<string | null> {
    try {
      return await this.repo.exposureOf(userId, expId);
    } catch {
      return null;
    }
  }

  /** True when this call logged the exposure. Never throws. */
  async exposeOnce(
    userId: string,
    expId: string,
    variant: string,
  ): Promise<boolean> {
    try {
      const added = await this.repo.addExposure(userId, {
        expId,
        variant,
        at: this.clock.now(),
      });
      if (!added) return false;
      this.identity.forget(userId);
      this.analytics.emit({
        name: 'experiment_exposure',
        userId,
        params: { exp_id: expId, variant, exposure_n: 1 },
      });
      return true;
    } catch (err) {
      this.logger.warn(
        `exposure ${expId} not logged: ${(err as Error)?.message ?? err}`,
      );
      return false;
    }
  }
}
