import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { RankedActivationService } from './ranked-activation.service';

/**
 * Every hour (BF34b NEW-2): when a mode's ranked-activation bar is met and
 * ranked is still off, the admin notice and the LEAD email go out once.
 * Safe on every instance (one alert row per mode, unique index).
 */
@Injectable()
export class RankedActivationAlertJob {
  private readonly logger = new Logger(RankedActivationAlertJob.name);

  constructor(private readonly ranked: RankedActivationService) {}

  @Cron('0 7 * * * *')
  async tick(): Promise<void> {
    try {
      await this.ranked.alertWhenMet();
    } catch (error) {
      this.logger.error(
        `Ranked activation check failed: ${error instanceof Error ? error.name : 'error'}`,
      );
    }
  }
}
