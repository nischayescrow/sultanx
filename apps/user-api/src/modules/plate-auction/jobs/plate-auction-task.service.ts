import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PlateAuctionService } from '../plate-auction.service';

@Injectable()
export class PlateAuctionTaskService {
  private readonly logger = new Logger(PlateAuctionTaskService.name);

  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  /**
   * Opens scheduled auctions whose startsAt has passed, sends the Remind me
   * pushes for the ones that opened, then closes ended live auctions. The
   * steps are isolated so a failure in one never skips the others.
   */
  @Cron('* * * * *', { timeZone: 'Asia/Riyadh' })
  async syncAuctionLifecycle() {
    try {
      const opened = await this.plateAuctionService.openScheduledAuctions();

      if (opened > 0) {
        this.logger.log(`Plate auction lifecycle: opened=${opened}`);
      }
    } catch (error) {
      this.logger.error(
        'Plate auction open sync failed',
        error instanceof Error ? error.stack : String(error),
      );
    }

    try {
      const sent = await this.plateAuctionService.sendDueAuctionReminders();

      if (sent > 0) {
        this.logger.log(`Plate auction reminders: sent=${sent}`);
      }
    } catch (error) {
      this.logger.error(
        'Plate auction reminder sweep failed',
        error instanceof Error ? error.stack : String(error),
      );
    }

    try {
      const closed = await this.plateAuctionService.closeDueAuctions();

      if (closed > 0) {
        this.logger.log(`Plate auction lifecycle: closed=${closed}`);
      }
    } catch (error) {
      this.logger.error(
        'Plate auction close sync failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
