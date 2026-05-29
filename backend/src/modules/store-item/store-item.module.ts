import { Module } from '@nestjs/common';
import { StoreItemService } from './store-item.service';
import { StoreItemController } from './store-item.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { StoreItemRepository } from './repositories/store-item.repository';
import { ItemModule } from '../item/item.module';
import { StoreItem, StoreItemSchema } from './schemas/store-item.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: StoreItem.name, schema: StoreItemSchema },
    ]),
    ItemModule,
  ],
  controllers: [StoreItemController],
  providers: [StoreItemService, StoreItemRepository],
  exports: [StoreItemService],
})
export class StoreItemModule {}
