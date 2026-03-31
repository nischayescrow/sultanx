import { Module } from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';
import { PlayerInventoryController } from './player-inventory.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlayerInventory,
  PlayerInventorySchema,
} from './schema/player-inventory.schema';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerInventory.name, schema: PlayerInventorySchema },
    ]),
  ],
  controllers: [PlayerInventoryController],
  providers: [PlayerInventoryService, PlayerInventoryRepository],
  exports: [PlayerInventoryService],
})
export class PlayerInventoryModule {}
