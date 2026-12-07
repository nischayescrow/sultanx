import { Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import {
  PlayerInventory,
  PlayerInventorySchema,
} from '../player-inventory/schema/player-inventory.schema';
import { RenameCardCreditRepository } from './rename-card-credit.repository';
import { RenameCardStack } from './rename-card-stack.service';
import {
  RenameCardCredit,
  RenameCardCreditSchema,
} from './schemas/rename-card-credit.schema';

/**
 * M21 · the Rename Card stack (player inventory) and its audit trail, on their
 * own (no other module deps), so Profile (the count, a rename), Support
 * (grants), reward grants (Level 12), sign-up (the starter card) and the
 * Store pack purchase can all use them without import loops.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RenameCardCredit.name, schema: RenameCardCreditSchema },
      { name: PlayerInventory.name, schema: PlayerInventorySchema },
    ]),
    AccountPurgeModule,
  ],
  providers: [RenameCardCreditRepository, RenameCardStack],
  exports: [RenameCardCreditRepository, RenameCardStack],
})
export class RenameCardCreditsModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly credits: RenameCardCreditRepository,
  ) {}

  /** Account deletion: this Captain's Rename Card audit rows (the stack goes with the inventory). */
  onModuleInit() {
    this.purge.register('rename-cards', ({ userId }) =>
      this.credits.deleteByUserId(userId),
    );
  }
}
