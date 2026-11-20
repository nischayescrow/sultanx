import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlateAuction,
  PlateAuctionSchema,
} from './schemas/plate-auction.schema';
import {
  PlateBid,
  PlateBidSchema,
  PlateEscrow,
  PlateEscrowSchema,
} from './schemas/plate-bid.schema';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateBidRepository } from './repositories/plate-bid.repository';
import { PlateAuctionService } from './plate-auction.service';
import { PlateAuctionController } from './plate-auction.controller';
import { PlateAuctionAdminController } from './plate-auction-admin.controller';
import { PlateAuctionTaskService } from './jobs/plate-auction-task.service';
import { WalletModule } from '../wallet/wallet.module';
import { RedisModule } from '../redis/redis.module';
import { SocketModule } from '../socket/socket.module';
import { UserModule } from '../user/user.module';
import { NotifModule } from '../notif/notif.module';
import { ClockModule } from '../clock/clock.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { PlatesModule } from '../plates/plates.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlateAuction.name, schema: PlateAuctionSchema },
      { name: PlateBid.name, schema: PlateBidSchema },
      { name: PlateEscrow.name, schema: PlateEscrowSchema },
    ]),
    forwardRef(() => WalletModule),
    RedisModule,
    ClockModule,
    AnalyticsModule,
    UserAuthProviderModule,
    // VipStatusService (VIP window #17; M19 fills it in).
    forwardRef(() => PlayerInventoryModule),
    // Plate registry: Crown grants + config (M20).
    forwardRef(() => PlatesModule),
    forwardRef(() => SocketModule),
    // AdminGuard (@AdminOnly) needs UserService.
    forwardRef(() => UserModule),
    // NT-017 / NT-018 pushes + Inbox receipts (M07).
    forwardRef(() => NotifModule),
  ],
  controllers: [PlateAuctionController, PlateAuctionAdminController],
  providers: [
    PlateAuctionService,
    PlateAuctionRepository,
    PlateBidRepository,
    PlateAuctionTaskService,
  ],
  exports: [PlateAuctionService],
})
export class PlateAuctionModule {}
