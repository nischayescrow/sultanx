import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PlateLeaseService } from '../plate-lease.service';

const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 60_000;

@Injectable()
export class PlateLeaseReclaimTaskService {
  private readonly logger = new Logger(PlateLeaseReclaimTaskService.name);

  constructor(private readonly plateLeaseService: PlateLeaseService) {}

  /** Daily sweep — reclaims expired seasonal plate leases. */
  @Cron('5 0 * * *', { timeZone: 'Asia/Riyadh' })
  async reclaimExpiredPlateLeases() {
    this.logger.log('Plate lease reclaim started');

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const result = await this.plateLeaseService.reclaimExpiredLeases();
        this.logger.log(
          `Plate lease reclaim succeeded (attempt ${attempt}): ${result.reclaimed} reclaimed`,
        );
        return;
      } catch (error) {
        this.logger.error(
          `Plate lease reclaim failed (attempt ${attempt}/${MAX_ATTEMPTS})`,
          error instanceof Error ? error.stack : String(error),
        );

        if (attempt === MAX_ATTEMPTS) {
          throw error;
        }

        const delayMs = RETRY_BASE_DELAY_MS * attempt;
        this.logger.warn(`Retrying plate lease reclaim in ${delayMs}ms`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
}
