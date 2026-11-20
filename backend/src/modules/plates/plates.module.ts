import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Plate,
  PlateDrop,
  PlateDropSchema,
  PlateSchema,
  PlateSegmentRow,
  PlateSegmentSchema,
} from './schemas/plate.schema';
import { PlatesRepository } from './plates.repository';
import { PlatesService } from './plates.service';
import { PlatesAdminService } from './plates-admin.service';
import { PlatesController } from './plates.controller';
import { PlatesAdminController } from './plates-admin.controller';
import { RemoteConfigModule } from '../config/config.module';
import { ClockModule } from '../clock/clock.module';
import { StoreModule } from '../store/store.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { UserModule } from '../user/user.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';

/** M20 · Number plates: registry, shop, Drop Day, Holders wall. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Plate.name, schema: PlateSchema },
      { name: PlateSegmentRow.name, schema: PlateSegmentSchema },
      { name: PlateDrop.name, schema: PlateDropSchema },
    ]),
    RemoteConfigModule,
    ClockModule,
    forwardRef(() => StoreModule),
    forwardRef(() => PlayerInventoryModule),
    // AdminGuard (@AdminOnly) needs UserService.
    forwardRef(() => UserModule),
    AccountPurgeModule,
  ],
  controllers: [PlatesController, PlatesAdminController],
  providers: [PlatesRepository, PlatesService, PlatesAdminService],
  exports: [PlatesService],
})
export class PlatesModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly plates: PlatesService,
  ) {}

  /**
   * Account deletion: owned plates stay retired, never resold (one owner
   * forever, #1); the registry row loses its owner link.
   */
  onModuleInit() {
    this.purge.register('plates', ({ userId }) => this.plates.purge(userId));
  }
}
