import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { IapService, VOIDED_LOOKBACK_MS } from './iap.service';

/**
 * M18: daily safety net behind the RTDN push. Takes back the RG of RG packs
 * refunded or charged back in the last 30 days (Play voided purchases) and
 * retries acknowledgements that failed. Idempotent; safe on every instance.
 */
@Injectable()
export class IapVoidedJob {
  private readonly logger = new Logger(IapVoidedJob.name);

  constructor(private readonly iap: IapService) {}

  @Cron('20 3 * * *', { timeZone: 'Asia/Riyadh' })
  async run(): Promise<void> {
    try {
      const refunded = await this.iap.reconcileVoided(
        new Date(Date.now() - VOIDED_LOOKBACK_MS),
      );
      const acked = await this.iap.retryAcknowledge();
      if (refunded || acked) {
        this.logger.log(
          `IAP voided reconcile: ${refunded} refunded, ${acked} acknowledge retries`,
        );
      }
    } catch (error) {
      this.logger.error(`IAP voided reconcile failed: ${String(error)}`);
    }
  }
}
