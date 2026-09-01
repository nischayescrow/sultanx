import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlateAuction,
  PlateAuctionSchema,
} from './schemas/plate-auction.schema';
import { PlateBid, PlateBidSchema } from './schemas/plate-bid.schema';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateBidRepository } from './repositories/plate-bid.repository';
import { PlateAuctionService } from './plate-auction.service';
import { PlateAuctionController } from './plate-auction.controller';
import { PlateAuctionTaskService } from './jobs/plate-auction-task.service';
import { WalletModule } from '../wallet/wallet.module';
import { PlateLeaseModule } from '../plate-lease/plate-lease.module';
import { SeasonModule } from '../season/season.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { RedisModule } from '../redis/redis.module';
import { SocketModule } from '../socket/socket.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlateAuction.name, schema: PlateAuctionSchema },
      { name: PlateBid.name, schema: PlateBidSchema },
    ]),
    forwardRef(() => WalletModule),
    forwardRef(() => PlateLeaseModule),
    SeasonModule,
    forwardRef(() => AssetDataModule),
    RedisModule,
    forwardRef(() => SocketModule),
  ],
  controllers: [PlateAuctionController],
  providers: [
    PlateAuctionService,
    PlateAuctionRepository,
    PlateBidRepository,
    PlateAuctionTaskService,
  ],
  exports: [PlateAuctionService],
})
export class PlateAuctionModule {}
