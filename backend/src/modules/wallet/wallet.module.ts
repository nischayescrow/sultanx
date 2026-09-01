import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from '../user/user.module';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { WalletTransactionRepository } from './repositories/wallet-transaction.repository';
import {
  WalletTransaction,
  WalletTransactionSchema,
} from './schemas/wallet-transaction.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: WalletTransaction.name, schema: WalletTransactionSchema },
    ]),
    forwardRef(() => UserModule),
  ],
  controllers: [WalletController],
  providers: [WalletService, WalletTransactionRepository],
  exports: [WalletService],
})
export class WalletModule {}
