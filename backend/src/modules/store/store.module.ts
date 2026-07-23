import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Store, StoreSchema } from './schemas/store.schema';
import { StoreService } from './store.service';
import { StoreController } from './store.controller';
import { StoreRepository } from './repositories/store.repository';
import { GameDataModule } from '../gameData/gameData.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { RedisModule } from '../redis/redis.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Store.name, schema: StoreSchema }]),
    GameDataModule,
    AssetDataModule,
    GameSettingModule,
    forwardRef(() => RedisModule),
  ],
  controllers: [StoreController],
  providers: [StoreService, StoreRepository],
  exports: [StoreService],
})
export class StoreModule {}
