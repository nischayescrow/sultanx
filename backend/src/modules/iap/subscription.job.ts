import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SubscriptionService } from './subscription.service';

/**
 * M19 safety nets behind the RTDN push: hourly, re-read subscriptions past
 * their expiry (renewal or lapse without a push) and the ones in grace / on
 * hold, and settle renewals the server missed (BF70 · TC-110); daily, grant member rewards still owed to active VIP members (a
 * season's car configured after their term started, a failed grant).
 * Idempotent; safe on every instance.
 */
@Injectable()
export class SubscriptionJob {
  private readonly logger = new Logger(SubscriptionJob.name);

  constructor(private readonly subs: SubscriptionService) {}

  @Cron('7 * * * *', { timeZone: 'Asia/Riyadh' })
  async resync(): Promise<void> {
    try {
      const n = await this.subs.resyncStale();
      if (n) this.logger.log(`subscriptions re-read: ${n}`);
    } catch (error) {
      this.logger.error(`subscription resync failed: ${String(error)}`);
    }
    try {
      const n = await this.subs.settleUncheckedOrders();
      if (n) this.logger.log(`subscriptions checked for missed orders: ${n}`);
    } catch (error) {
      this.logger.error(`missed order check failed: ${String(error)}`);
    }
  }

  @Cron('40 3 * * *', { timeZone: 'Asia/Riyadh' })
  async memberRewards(): Promise<void> {
    try {
      const n = await this.subs.grantDueRewards();
      if (n) this.logger.log(`member rewards granted: ${n}`);
    } catch (error) {
      this.logger.error(`member reward catch-up failed: ${String(error)}`);
    }
  }
}
