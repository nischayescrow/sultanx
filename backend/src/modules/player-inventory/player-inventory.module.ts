import { forwardRef, Module } from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';
import { PlayerInventoryController } from './player-inventory.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlayerInventory,
  PlayerInventorySchema,
} from './schema/player-inventory.schema';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { UserModule } from '../user/user.module';
import { RewardTransactionModule } from '../reward-transaction/reward-transaction.module';
import { RewardModule } from '../reward/reward.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerInventory.name, schema: PlayerInventorySchema },
    ]),
    forwardRef(() => UserModule),
    RewardTransactionModule,
    RewardModule,
    forwardRef(() => RedisModule),
  ],
  controllers: [PlayerInventoryController],
  providers: [PlayerInventoryService, PlayerInventoryRepository],
  exports: [PlayerInventoryService],
})
export class PlayerInventoryModule {}
