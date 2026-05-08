import { Module } from '@nestjs/common';
import { RewardItemService } from './reward-item.service';
import { RewardItemController } from './reward-item.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { RewardItem, RewardItemSchema } from './schemas/reward-item.schema';
import { RewardItemRepository } from './repositories/reward-item.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RewardItem.name, schema: RewardItemSchema },
    ]),
  ],
  controllers: [RewardItemController],
  providers: [RewardItemService, RewardItemRepository],
  exports: [RewardItemService],
})
export class RewardItemModule {}
