import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  WalletTransaction,
  WalletTransactionSchema,
} from './schemas/wallet-transaction.schema';
import { WalletTransactionRepository } from './repositories/wallet-transaction.repository';
import { WalletService } from './wallet.service';
import { WalletController } from './wallet.controller';
import { UserModule } from '../user/user.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: WalletTransaction.name, schema: WalletTransactionSchema },
    ]),
    forwardRef(() => UserModule),
  ],
  controllers: [WalletController],
  providers: [WalletTransactionRepository, WalletService],
  exports: [WalletService],
})
export class WalletModule {}
