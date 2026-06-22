import { Module } from '@nestjs/common';
import { StoreItemService } from './store-item.service';
import { StoreItemController } from './store-item.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { StoreItemRepository } from './repositories/store-item.repository';
import { ItemModule } from '../assetData/item.module';
import { StoreItem, StoreItemSchema } from './schemas/store-item.schema';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: StoreItem.name, schema: StoreItemSchema },
    ]),
    ItemModule,
    RedisModule,
  ],
  controllers: [StoreItemController],
  providers: [StoreItemService, StoreItemRepository],
  exports: [StoreItemService],
})
export class StoreItemModule {}
