import {
  BadRequestException,
  ConflictException,
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { isMongoTransactionsEnabled } from '@/common/mongo/transaction.util';
import { UserService } from '../user/user.service';
import { WalletTransactionRepository } from './repositories/wallet-transaction.repository';
import {
  WalletApplyParams,
  WalletApplyResult,
  WalletBalances,
  WalletCurrency,
  WalletSource,
  WalletTransactionListItem,
  WalletTrxnDirection,
} from './types/wallet.type';
import { WalletTransactionsQueryDto } from './dto/wallet.dto';

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly walletTrxnRepo: WalletTransactionRepository,
  ) {}

  async getBalances(userId: string): Promise<{ data: WalletBalances }> {
    const balances = await this.userService.getWalletBalances(userId);
    return { data: balances };
  }

  async getTransactions(
    userId: string,
    query: WalletTransactionsQueryDto,
  ): Promise<{ data: WalletTransactionListItem[]; total: number }> {
    const limit = query.limit ?? 20;
    const page = query.page ?? 0;

    const { data, total } = await this.walletTrxnRepo.findByUserId(userId, {
      currency: query.currency,
      limit,
      page,
    });

    return {
      data: data.map((row) => ({
        id: String(row._id),
        currency: row.currency,
        direction: row.direction,
        amount: row.amount,
        balanceBefore: row.balanceBefore,
        balanceAfter: row.balanceAfter,
        source: row.source,
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        meta: row.meta,
        createdAt: row.createdAt,
      })),
      total,
    };
  }

  async applyCredit(params: WalletApplyParams): Promise<WalletApplyResult> {
    return this.apply(params, WalletTrxnDirection.CREDIT);
  }

  async applyDebit(params: WalletApplyParams): Promise<WalletApplyResult> {
    return this.apply(params, WalletTrxnDirection.DEBIT);
  }

  private async apply(
    params: WalletApplyParams,
    direction: WalletTrxnDirection,
  ): Promise<WalletApplyResult> {
    this.assertValidAmount(params.amount);

    if (params.idempotencyKey) {
      const existing = await this.walletTrxnRepo.findByIdempotencyKey(
        params.idempotencyKey,
      );

      if (existing) {
        this.assertReplayOwner(existing, params.userId);
        return this.toApplyResult(existing, true);
      }
    }

    const delta =
      direction === WalletTrxnDirection.CREDIT ? params.amount : -params.amount;

    if (isMongoTransactionsEnabled()) {
      return this.applyInTransaction(params, direction, delta);
    }

    const balanceChange = await this.userService.adjustWalletCurrency(
      params.userId,
      params.currency,
      delta,
    );

    if (!balanceChange) {
      if (direction === WalletTrxnDirection.DEBIT) {
        throw new BadRequestException(
          `Insufficient ${params.currency} balance!`,
        );
      }

      throw new NotFoundException('User do not found!');
    }

    try {
      const created = await this.walletTrxnRepo.create({
        userId: params.userId,
        currency: params.currency,
        direction,
        amount: params.amount,
        balanceBefore: balanceChange.balanceBefore,
        balanceAfter: balanceChange.balanceAfter,
        source: params.source,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        idempotencyKey: params.idempotencyKey,
        meta: params.meta,
      });

      return this.toApplyResult(created, false);
    } catch (error) {
      await this.userService.adjustWalletCurrency(
        params.userId,
        params.currency,
        -delta,
      );

      if (this.isDuplicateIdempotencyError(error) && params.idempotencyKey) {
        const existing = await this.walletTrxnRepo.findByIdempotencyKey(
          params.idempotencyKey,
        );

        if (existing) {
          this.assertReplayOwner(existing, params.userId);
          return this.toApplyResult(existing, true);
        }
      }

      console.log(error);
      throw new InternalServerErrorException(
        'Wallet transaction could not be recorded!',
      );
    }
  }

  /** Balance change + ledger row in one Mongo transaction; a failed insert rolls the balance back. */
  private async applyInTransaction(
    params: WalletApplyParams,
    direction: WalletTrxnDirection,
    delta: number,
  ): Promise<WalletApplyResult> {
    try {
      const created = await this.walletTrxnRepo.runInTransaction(
        async (session) => {
          const balanceChange = await this.userService.adjustWalletCurrency(
            params.userId,
            params.currency,
            delta,
            session,
          );

          if (!balanceChange) {
            if (direction === WalletTrxnDirection.DEBIT) {
              throw new BadRequestException(
                `Insufficient ${params.currency} balance!`,
              );
            }
            throw new NotFoundException('User do not found!');
          }

          return this.walletTrxnRepo.create(
            {
              userId: params.userId,
              currency: params.currency,
              direction,
              amount: params.amount,
              balanceBefore: balanceChange.balanceBefore,
              balanceAfter: balanceChange.balanceAfter,
              source: params.source,
              referenceType: params.referenceType,
              referenceId: params.referenceId,
              idempotencyKey: params.idempotencyKey,
              meta: params.meta,
            },
            session,
          );
        },
      );

      await this.userService.syncCanonicalUserCache(params.userId);
      return this.toApplyResult(created, false);
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      if (this.isDuplicateIdempotencyError(error) && params.idempotencyKey) {
        const existing = await this.walletTrxnRepo.findByIdempotencyKey(
          params.idempotencyKey,
        );

        if (existing) {
          this.assertReplayOwner(existing, params.userId);
          return this.toApplyResult(existing, true);
        }
      }

      this.logger.error(`Wallet transaction failed: ${String(error)}`);
      throw new InternalServerErrorException(
        'Wallet transaction could not be recorded!',
      );
    }
  }

  /** Ledger row recorded under an idempotency key, if any (reconciliation). */
  async findTransactionByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<WalletApplyResult | null> {
    const row = await this.walletTrxnRepo.findByIdempotencyKey(idempotencyKey);
    return row ? this.toApplyResult(row, true) : null;
  }

  /** Keys are global; a replay must never hand back another user's row. */
  private assertReplayOwner(row: { userId: unknown }, userId: string): void {
    if (String(row.userId) !== userId) {
      throw new ConflictException('Idempotency key already used!');
    }
  }

  private assertValidAmount(amount: number): void {
    if (!Number.isFinite(amount) || amount < 1) {
      throw new BadRequestException(
        'Wallet amount must be a positive integer!',
      );
    }
  }

  private isDuplicateIdempotencyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    );
  }

  private toApplyResult(
    row: {
      _id: unknown;
      currency: WalletCurrency;
      direction: WalletTrxnDirection;
      amount: number;
      balanceBefore: number;
      balanceAfter: number;
    },
    idempotentReplay: boolean,
  ): WalletApplyResult {
    return {
      transactionId: String(row._id),
      currency: row.currency,
      direction: row.direction,
      amount: row.amount,
      balanceBefore: row.balanceBefore,
      balanceAfter: row.balanceAfter,
      idempotentReplay,
    };
  }
}

/** Convenience re-exports for callers (auction, store, admin). */
export { WalletCurrency, WalletSource, WalletTrxnDirection };
