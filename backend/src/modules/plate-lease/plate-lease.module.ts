import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { CarConfigModule } from '../car-config/car-config.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { RedisModule } from '../redis/redis.module';
import { PlateLeaseService } from './plate-lease.service';
import { PlateLeaseRegistryRepository } from './repositories/plate-lease-registry.repository';
import {
  PlateLeaseRegistry,
  PlateLeaseRegistrySchema,
} from './schemas/plate-lease-registry.schema';
import { PlateLeaseReclaimTaskService } from './jobs/plate-lease-reclaim-task.service';

/**
 * Plate lease registry and grant/revoke — internal service only (no player HTTP).
 * Mutations: auction win (cron close), daily reclaim cron, or admin Mongo / admin app.
 * Players only equip owned plates via car-config; they cannot grant/revoke leases here.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlateLeaseRegistry.name, schema: PlateLeaseRegistrySchema },
    ]),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => CarConfigModule),
    forwardRef(() => AssetDataModule),
    forwardRef(() => RedisModule),
  ],
  providers: [
    PlateLeaseService,
    PlateLeaseRegistryRepository,
    PlateLeaseReclaimTaskService,
  ],
  exports: [PlateLeaseService],
})
export class PlateLeaseModule {}
