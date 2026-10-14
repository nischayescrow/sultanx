import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  WalletTransaction,
  WalletTransactionDocument,
} from '../schemas/wallet-transaction.schema';
import { MongoEntity } from '@/types/common.type';
import { WalletCurrency } from '../types/wallet.type';

export type CreateWalletTransactionInput = {
  userId: string;
  currency: WalletCurrency;
  direction: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  source: string;
  referenceType?: string;
  referenceId?: string;
  idempotencyKey?: string;
  meta?: Record<string, unknown>;
};

@Injectable()
export class WalletTransactionRepository {
  constructor(
    @InjectModel(WalletTransaction.name)
    private readonly walletTrxnModel: Model<WalletTransactionDocument>,
  ) {}

  async create(
    data: CreateWalletTransactionInput,
  ): Promise<WalletTransactionDocument> {
    const doc = new this.walletTrxnModel(data);
    return doc.save();
  }

  async findByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<MongoEntity<WalletTransaction> | null> {
    return this.walletTrxnModel.findOne({ idempotencyKey }).lean();
  }
}
