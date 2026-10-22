import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { GameApiService } from '@/modules/game-api/game-api.service';
import { UserService } from '../user/user.service';
import { WalletTransactionRepository } from './repositories/wallet-transaction.repository';
import { AdminCreditWalletDto } from './dto/wallet.dto';
import {
  WalletApplyParams,
  WalletApplyResult,
  WalletBalances,
  WalletCurrency,
  WalletSource,
  WalletTrxnDirection,
} from './types/wallet.type';
import { MongoEntity } from '@/types/common.type';
import { WalletTransaction } from './schemas/wallet-transaction.schema';

@Injectable()
export class WalletService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly walletTrxnRepo: WalletTransactionRepository,
    private readonly game: GameApiService,
  ) {}

  async getBalances(userId: string): Promise<{ data: WalletBalances }> {
    const balances = await this.userService.getWalletBalances(userId);
    return { data: balances };
  }

  /**
   * ADMIN correction through DriftGame's ledger (`POST /wallet/admin/credit`,
   * MF1): the game runs the currency rules, idempotency and the audit row.
   */
  async adminCredit(
    dto: AdminCreditWalletDto,
    authorization: string | undefined,
  ): Promise<{ data: WalletApplyResult }> {
    return this.game.post<{ data: WalletApplyResult }>(
      '/wallet/admin/credit',
      authorization,
      {
        user_id: dto.userId,
        currency: dto.currency,
        amount: dto.amount,
        reason: dto.note,
        idempotency_key: dto.idempotencyKey ?? randomUUID(),
      },
    );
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
        return this.toApplyResult(existing, true);
      }
    }

    const delta =
      direction === WalletTrxnDirection.CREDIT ? params.amount : -params.amount;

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
      throw new NotFoundException('User not found!');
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
          return this.toApplyResult(existing, true);
        }
      }

      throw new InternalServerErrorException(
        'Wallet transaction could not be recorded!',
      );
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

  /** Looks up a wallet row by its idempotency key (e.g. a plate bid debit). */
  async findTransactionByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<WalletApplyResult | null> {
    const row = await this.walletTrxnRepo.findByIdempotencyKey(idempotencyKey);
    return row ? this.toApplyResult(row, true) : null;
  }

  private toApplyResult(
    row:
      | MongoEntity<WalletTransaction>
      | {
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

export { WalletCurrency, WalletSource, WalletTrxnDirection };
