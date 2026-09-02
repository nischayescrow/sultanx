import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlateLeaseRegistry,
  PlateLeaseRegistrySchema,
} from './schemas/plate-lease-registry.schema';
import { PlateLeaseRegistryRepository } from './repositories/plate-lease-registry.repository';
import { PlateLeaseService } from './plate-lease.service';
import { PlateLeaseController } from './plate-lease.controller';
import { AssetDataModule } from '../asset-data/asset-data.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { CarConfigModule } from '../car-config/car-config.module';
import { UserModule } from '../user/user.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlateLeaseRegistry.name, schema: PlateLeaseRegistrySchema },
    ]),
    forwardRef(() => AssetDataModule),
    PlayerInventoryModule,
    CarConfigModule,
    forwardRef(() => UserModule),
  ],
  controllers: [PlateLeaseController],
  providers: [PlateLeaseRegistryRepository, PlateLeaseService],
  exports: [PlateLeaseService],
})
export class PlateLeaseModule {}
