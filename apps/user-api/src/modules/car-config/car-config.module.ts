import { forwardRef, Module } from '@nestjs/common';
import { CarConfigService } from './car-config.service';
import { MongooseModule } from '@nestjs/mongoose';
import { CarConfig, CarConfigSchema } from './schema/car-config.schema';
import { CarConfigRepository } from './repository/car-config.repository';
import { RedisModule } from '../redis/redis.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { AssetDataModule } from '../assetData/assetData.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: CarConfig.name,
        schema: CarConfigSchema,
      },
    ]),
    forwardRef(() => RedisModule),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => AssetDataModule),
  ],
  providers: [CarConfigService, CarConfigRepository],
  exports: [CarConfigService, CarConfigRepository],
})
export class CarConfigModule {}
