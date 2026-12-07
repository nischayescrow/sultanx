import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerInventoryService } from './player-inventory.service';
import { PlayerInventoryRepository } from './repositories/player-inventory.repository';
import {
  PlayerInventory,
  PlayerInventorySchema,
} from './schemas/player-inventory.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerInventory.name, schema: PlayerInventorySchema },
    ]),
  ],
  providers: [PlayerInventoryService, PlayerInventoryRepository],
  exports: [PlayerInventoryService],
})
export class PlayerInventoryModule {}
