import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import {
  WalletTransaction,
  WalletTransactionDocument,
} from '../schemas/wallet-transaction.schema';
import { MongoEntity } from '@/types/common.type';
import { runInMongoTransaction } from '@/common/mongo/transaction.util';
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
    session?: ClientSession,
  ): Promise<WalletTransactionDocument> {
    const doc = new this.walletTrxnModel(data);
    return doc.save({ session });
  }

  /** Transaction on this model's connection (balance + ledger commit together). */
  async runInTransaction<T>(
    fn: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    return runInMongoTransaction(this.walletTrxnModel.db, fn);
  }

  async findByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<MongoEntity<WalletTransaction> | null> {
    return this.walletTrxnModel.findOne({ idempotencyKey }).lean();
  }

  async findByUserId(
    userId: string,
    options: {
      currency?: WalletCurrency;
      limit: number;
      page: number;
    },
  ): Promise<{ data: MongoEntity<WalletTransaction>[]; total: number }> {
    const filter: Record<string, unknown> = { userId };
    if (options.currency) {
      filter.currency = options.currency;
    }

    const skip = options.page * options.limit;

    const [data, total] = await Promise.all([
      this.walletTrxnModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(options.limit)
        .lean(),
      this.walletTrxnModel.countDocuments(filter),
    ]);

    return { data, total };
  }
}
