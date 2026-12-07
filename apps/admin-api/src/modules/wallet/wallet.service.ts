import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { GameApiService } from '@/modules/game-api/game-api.service';
import { UserService } from '../user/user.service';
import { AdminCreditWalletDto } from './dto/wallet.dto';
import {
  WalletApplyResult,
  WalletBalances,
  WalletCurrency,
  WalletSource,
  WalletTrxnDirection,
} from './types/wallet.type';

/**
 * Admin wallet: balances are read here; every credit goes through
 * DriftGame's ledger (MF1). The admin never writes balances or ledger rows.
 */
@Injectable()
export class WalletService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly game: GameApiService,
  ) {}

  async getBalances(userId: string): Promise<{ data: WalletBalances }> {
    const balances = await this.userService.getWalletBalances(userId);
    return { data: balances };
  }

  /**
   * ADMIN correction through DriftGame's ledger (`POST /wallet/admin/credit`,
   * MF1): the game runs the currency rules, idempotency and the audit row.
   * Deprecated (M26d, Maulik §87.3): the game route is now an alias of the
   * test-account gift (test accounts only); use `admin/test-accounts/:id/gifts`.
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
}

export { WalletCurrency, WalletSource, WalletTrxnDirection };
