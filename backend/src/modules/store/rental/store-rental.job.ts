import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DailyCalendarService } from '../../daily-reward/daily-calendar.service';

/**
 * M17: Day 5 claims made before the rental system (`pending_rental_system`)
 * get their drop-car rental on boot and hourly, while it can still start
 * (before the Monday reset). Idempotent (weekly key); safe on every instance.
 */
@Injectable()
export class StoreRentalJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(StoreRentalJob.name);

  constructor(private readonly calendar: DailyCalendarService) {}

  onApplicationBootstrap(): void {
    void this.tick();
  }

  @Cron('0 7 * * * *')
  async tick(): Promise<void> {
    try {
      const n = await this.calendar.grantPendingRentals();
      if (n) this.logger.log(`Day 5 rentals granted from earlier claims: ${n}`);
    } catch (error) {
      this.logger.error(`Day 5 rental backfill failed: ${String(error)}`);
    }
  }
}
