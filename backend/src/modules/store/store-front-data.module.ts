import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AnalyticsModule } from '../analytics/analytics.module';
import { ClockModule } from '../clock/clock.module';
import { DAILY_RENTAL_GRANTER } from '../daily-reward/daily-rental.hook';
import {
  StoreArchive,
  StoreArchiveSchema,
  StoreItemCycle,
  StoreItemCycleSchema,
  StoreItemStat,
  StoreItemStatSchema,
  StoreOrder,
  StoreOrderSchema,
  StorePlayer,
  StorePlayerSchema,
  StoreRental,
  StoreRentalSchema,
  StoreSlot,
  StoreSlotSchema,
  StoreTestDrive,
  StoreTestDriveSchema,
  StoreVote,
  StoreVoteSchema,
} from './schemas/store-front.schema';
import { StoreFrontRepository } from './repositories/store-front.repository';
import { StoreClock } from './front/store-clock';
import { StoreRentalService } from './rental/store-rental.service';

/**
 * M17 store collections + rentals, kept light so the Daily Reward module can
 * import it for the Day 5 rental (`DAILY_RENTAL_GRANTER`) without pulling the
 * store front (wallet, inventory, config) into its import graph.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: StoreOrder.name, schema: StoreOrderSchema },
      { name: StoreSlot.name, schema: StoreSlotSchema },
      { name: StoreItemStat.name, schema: StoreItemStatSchema },
      { name: StoreItemCycle.name, schema: StoreItemCycleSchema },
      { name: StorePlayer.name, schema: StorePlayerSchema },
      { name: StoreArchive.name, schema: StoreArchiveSchema },
      { name: StoreVote.name, schema: StoreVoteSchema },
      { name: StoreRental.name, schema: StoreRentalSchema },
      { name: StoreTestDrive.name, schema: StoreTestDriveSchema },
    ]),
    ClockModule,
    AnalyticsModule,
  ],
  providers: [
    StoreFrontRepository,
    StoreClock,
    StoreRentalService,
    { provide: DAILY_RENTAL_GRANTER, useExisting: StoreRentalService },
  ],
  exports: [
    StoreFrontRepository,
    StoreClock,
    StoreRentalService,
    DAILY_RENTAL_GRANTER,
  ],
})
export class StoreFrontDataModule {}
