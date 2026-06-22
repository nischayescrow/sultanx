import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AssetData, AssetDataSchema } from './schemas/assetData.schema';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { AssetDataController } from './assetData.controller';
import { AssetDataRepository } from './repositories/assetData.repository';
import { AssetDataService } from './assetData.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AssetData.name, schema: AssetDataSchema },
    ]),
    forwardRef(() => RedisModule),
    LocalizationModule,
  ],
  controllers: [AssetDataController],
  providers: [AssetDataService, AssetDataRepository],
  exports: [AssetDataService],
})
export class AssetDataModule {}
