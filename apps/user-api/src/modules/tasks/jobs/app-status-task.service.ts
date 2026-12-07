import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { MaintenanceService } from '@/modules/app-status/maintenance.service';
import { VersionPolicyService } from '@/modules/app-status/version-policy.service';

/** Maintenance timers and the 14-day auto-MSV (P8.2.3.2, P8.2.5). */
@Injectable()
export class AppStatusTaskService {
  private readonly logger = new Logger(AppStatusTaskService.name);

  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly versionPolicy: VersionPolicyService,
  ) {}

  /** Every 15 s: T−5 min warning and window start events (once per window). */
  @Cron('*/15 * * * * *')
  async maintenanceTick(): Promise<void> {
    try {
      const event = await this.maintenance.tick();
      if (event) this.logger.log(`maintenance:status ${event} sent`);
    } catch (error) {
      this.logger.error(`Maintenance tick failed: ${String(error)}`);
    }
  }

  /** Every 15 min: a release becomes the MSV 14 days after it ships (MV-R10). */
  @Cron('0 */15 * * * *')
  async autoMsv(): Promise<void> {
    try {
      await this.versionPolicy.promoteDue();
    } catch (error) {
      this.logger.error(`Auto-MSV failed: ${String(error)}`);
    }
  }
}
