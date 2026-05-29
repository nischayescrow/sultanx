import { Module } from '@nestjs/common';
import { InventoryTransactionService } from './inventory-transaction.service';
import { InventoryTransactionController } from './inventory-transaction.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  InventoryTrnx,
  InventoryTrnxSchema,
} from './schemas/inventory-transaction.schema';
import { InventoryTrxnRepository } from './repositories/inventory-transaction.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: InventoryTrnx.name, schema: InventoryTrnxSchema },
    ]),
  ],
  controllers: [InventoryTransactionController],
  providers: [InventoryTransactionService, InventoryTrxnRepository],
  exports: [InventoryTransactionService],
})
export class InventoryTransactionModule {}
