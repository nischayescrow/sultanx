import { Module } from '@nestjs/common';
import { PlateAuctionService } from './plate-auction.service';
import { PlateAuctionController } from './plate-auction.controller';

/**
 * ADM-14 on DriftGame's plate-auction admin API (M20). No own collection:
 * the old lease-model `plate_auctions` / `plate_bids` schemas are gone, so
 * the admin no longer rebuilds the pre-M20 unique index on start.
 */
@Module({
  controllers: [PlateAuctionController],
  providers: [PlateAuctionService],
})
export class PlateAuctionModule {}
