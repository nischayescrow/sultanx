import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PlateAuctionService } from '../plate-auction.service';

@Injectable()
export class PlateAuctionTaskService {
  private readonly logger = new Logger(PlateAuctionTaskService.name);

  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  /** Opens scheduled auctions and closes expired live ones. */
  @Cron('* * * * *', { timeZone: 'Asia/Riyadh' })
  async syncAuctionLifecycle() {
    try {
      const opened = await this.plateAuctionService.openScheduledAuctions();
      const closed = await this.plateAuctionService.closeDueAuctions();

      if (opened > 0 || closed > 0) {
        this.logger.log(
          `Plate auction lifecycle: opened=${opened}, closed=${closed}`,
        );
      }
    } catch (error) {
      this.logger.error(
        'Plate auction lifecycle sync failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
