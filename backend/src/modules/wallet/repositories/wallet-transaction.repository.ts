import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import {
  WalletTransaction,
  WalletTransactionDocument,
} from '../schemas/wallet-transaction.schema';
import { MongoEntity } from '@/types/common.type';
import { runInMongoTransaction } from '@/common/mongo/transaction.util';
import { LedgerAsset } from '../types/wallet.type';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

export type CreateWalletTransactionInput = {
  userId: string;
  currency: LedgerAsset;
  direction: string;
  amount: number;
  balanceBefore: number | null;
  balanceAfter: number | null;
  source: string;
  referenceType?: string;
  referenceId?: string;
  idempotencyKey?: string;
  meta?: Record<string, unknown>;
  dayKey?: string;
  seasonId?: string;
  capKey?: string;
  base?: number;
  prosperityIndex?: number;
  passId?: string;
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
    session?: ClientSession,
  ): Promise<MongoEntity<WalletTransaction> | null> {
    return this.walletTrxnModel
      .findOne({ idempotencyKey })
      .session(session ?? null)
      .lean();
  }

  async findByUserId(
    userId: string,
    options: {
      currency?: LedgerAsset;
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

  /** Newest first; `cursor` is the id of the last row of the previous page. */
  async listLedger(
    userId: string,
    options: { asset?: LedgerAsset; cursor?: string; limit: number },
  ): Promise<MongoEntity<WalletTransaction>[]> {
    const filter: Record<string, unknown> = {
      userId: new Types.ObjectId(userId),
    };
    if (options.asset) filter.currency = options.asset;
    if (options.cursor)
      filter._id = { $lt: new Types.ObjectId(options.cursor) };

    return this.walletTrxnModel
      .find(filter)
      .sort({ _id: -1 })
      .limit(options.limit)
      .lean();
  }

  /** Sum of `amount` over the user's rows of one asset, direction and source set. */
  async sumAmount(
    userId: string,
    options: {
      asset: LedgerAsset;
      direction: string;
      sources: string[];
      /** Only rows of this match (`meta.match_id`, Drift Club prizes). */
      matchId?: string;
    },
  ): Promise<number> {
    const [row] = await this.walletTrxnModel.aggregate<{ total: number }>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          currency: options.asset,
          direction: options.direction,
          source: { $in: options.sources },
          ...(options.matchId ? { 'meta.match_id': options.matchId } : {}),
        },
      },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    return row?.total ?? 0;
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.walletTrxnModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
