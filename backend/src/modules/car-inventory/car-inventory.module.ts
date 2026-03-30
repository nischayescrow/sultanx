import { Module } from '@nestjs/common';
import { CarInventoryService } from './car-inventory.service';
import { CarInventoryController } from './car-inventory.controller';

@Module({
  controllers: [CarInventoryController],
  providers: [CarInventoryService],
})
export class CarInventoryModule {}
