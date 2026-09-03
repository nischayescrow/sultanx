import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PlateAuctionService } from '../plate-auction.service';

@Injectable()
export class PlateAuctionTaskService {
  private readonly logger = new Logger(PlateAuctionTaskService.name);

  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  /**
   * Closes expired live auctions only.
   * Opening / making an auction live is admin-only (not driven by this cron).
   */
  @Cron('* * * * *', { timeZone: 'Asia/Riyadh' })
  async syncAuctionLifecycle() {
    try {
      const closed = await this.plateAuctionService.closeDueAuctions();

      if (closed > 0) {
        this.logger.log(`Plate auction lifecycle: closed=${closed}`);
      }
    } catch (error) {
      this.logger.error(
        'Plate auction lifecycle sync failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
