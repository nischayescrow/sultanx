import { forwardRef, Module } from '@nestjs/common';
import { StoreModule } from '../store/store.module';
import { WalletModule } from '../wallet/wallet.module';
import { RenameCardController } from './rename-card.controller';
import { RenameCardCreditsModule } from './rename-card-credits.module';
import { RenameCardService } from './rename-card.service';

/** M21 · STO-27 Rename Card packs (RG, M17 pipeline). */
@Module({
  imports: [
    RenameCardCreditsModule,
    forwardRef(() => StoreModule),
    forwardRef(() => WalletModule),
  ],
  controllers: [RenameCardController],
  providers: [RenameCardService],
  exports: [RenameCardService],
})
export class RenameCardModule {}
