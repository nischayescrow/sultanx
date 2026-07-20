import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CarModule } from '../car/car.module';
import { GameDataModule } from '../game-data/game-data.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { AssetDataController } from './asset-data.controller';
import { AssetDataService } from './asset-data.service';
import { AssetDataRepository } from './repositories/assetData.repository';
import { AssetData, AssetDataSchema } from './schemas/assetData.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AssetData.name, schema: AssetDataSchema },
    ]),
    LocalizationModule,
    RedisModule,
    forwardRef(() => GameDataModule),
    forwardRef(() => CarModule),
  ],
  controllers: [AssetDataController],
  providers: [AssetDataService, AssetDataRepository],
  exports: [AssetDataService],
})
export class AssetDataModule {}
