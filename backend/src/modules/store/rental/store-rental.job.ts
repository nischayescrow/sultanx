import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DailyCalendarService } from '../../daily-reward/daily-calendar.service';
import { StoreRentService } from './store-rent.service';
import { StoreTestDriveService } from './store-test-drive.service';
import { RedropNoticeService } from '../front/redrop-notice.service';

/**
 * M17: Day 5 claims made before the rental system (`pending_rental_system`)
 * get their drop-car rental on boot and hourly, while it can still start
 * (before the Monday reset). Idempotent (weekly key); safe on every instance.
 * G07: the minute sweep (rental ends, NT-015, quiet Test Drives).
 * BF18: + NT-013 'Your vote won' in the Re-Drop week.
 */
@Injectable()
export class StoreRentalJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(StoreRentalJob.name);

  constructor(
    private readonly calendar: DailyCalendarService,
    private readonly rent: StoreRentService,
    private readonly testDrives: StoreTestDriveService,
    private readonly redropNotices: RedropNoticeService,
  ) {}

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

  /**
   * G07, every minute (all idempotent, safe on every instance): rentals
   * whose term is over end (Car Trial #8), NT-015 'Keep your build' goes out
   * before the end, Test Drives whose app went quiet close.
   */
  @Cron('30 * * * * *')
  async minute(): Promise<void> {
    try {
      const ended = await this.rent.expireDue();
      if (ended) this.logger.log(`Rentals ended: ${ended}`);
      const told = await this.rent.noticeDue();
      if (told) this.logger.log(`NT-015 rental notices: ${told}`);
      const closed = await this.testDrives.closeStale();
      if (closed) this.logger.log(`Quiet test drives closed: ${closed}`);
    } catch (error) {
      this.logger.error(`Rental sweep failed: ${String(error)}`);
    }
    try {
      const won = await this.redropNotices.sweep();
      if (won) this.logger.log(`NT-013 Re-Drop vote notices: ${won}`);
    } catch (error) {
      this.logger.error(`NT-013 sweep failed: ${String(error)}`);
    }
  }
}
