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
import type { ClientSession } from 'mongoose';
import { isMongoTransactionsEnabled } from '@/common/mongo/transaction.util';
import type { MongoEntity } from '@/types/common.type';
import { UserService } from '../user/user.service';
import { ClockService } from '../clock/clock.service';
import {
  applyRate,
  ProsperityRate,
  ProsperityService,
} from '../config/prosperity.service';
import { toBp } from '../config/keys/prosperity.schema';
import { RemoteConfigService } from '../config/config.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { WalletTransactionRepository } from './repositories/wallet-transaction.repository';
import { DailyCounterRepository } from './repositories/daily-counter.repository';
import type { WalletTransaction } from './schemas/wallet-transaction.schema';
import {
  FORTUNE_SOURCES,
  LedgerAsset,
  LedgerCappedGrantParams,
  LedgerCappedGrantResult,
  LedgerGrantParams,
  LedgerGrantResult,
  LedgerListItem,
  PROSPERITY_SOURCE_BY_WALLET_SOURCE,
  WalletApplyParams,
  WalletApplyResult,
  WalletBalances,
  WalletCurrency,
  WalletSource,
  WalletTransactionListItem,
  WalletTrxnDirection,
} from './types/wallet.type';
import { LedgerQueryDto, WalletTransactionsQueryDto } from './dto/wallet.dto';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { assertCreditAllowed } from './ledger-policy';
import { rgNegativeError } from './rg-negative';

/** Assets projected onto `users` (RXP is applied by the rank engine, BPXP per pass in P5). */
const PROJECTED: ReadonlySet<LedgerAsset> = new Set([
  LedgerAsset.RC,
  LedgerAsset.RG,
  LedgerAsset.LXP,
]);
const MAX_LXP_MULTIPLIER = 10;
/** `daily_counters` key: RC credited per player per Riyadh day (B5). */
export const RC_EARNED_COUNTER = 'rc_earned';

type GrantContext = {
  dayKey: string;
  rate: ProsperityRate | null;
  multiplierBp: number;
};

/**
 * EV-004 `currency_earn.source` per ledger source (Analytics GDD enum; same
 * player-facing names as the M22 income board). Others → `other`.
 */
export const EV004_SOURCE_BY_WALLET_SOURCE: Readonly<
  Partial<Record<WalletSource, string>>
> = {
  [WalletSource.MATCH]: 'race_income',
  [WalletSource.MISSION]: 'contracts',
  [WalletSource.DAILY_BONUS]: 'daily_bonus',
  [WalletSource.CLUB_CHALLENGE]: 'challenge_prizes',
  [WalletSource.CUP]: 'tournament_prizes',
  [WalletSource.MILESTONE]: 'milestone_rewards',
  [WalletSource.REFUND]: 'refund',
};

type GrantOutcome = {
  row: MongoEntity<WalletTransaction> | null;
  base: number;
  granted: number;
  prosperityIndex: number | null;
  today: number | null;
  /** Units this grant added to the cap counter (capped grants only). */
  counted?: number;
  /** The cap cut this grant (capped grants only). */
  cut?: boolean;
  /** Per Income line paid, when the grant had `lines` (Tycoon #13). */
  linesGranted?: number[];
  replay: boolean;
  /** RC credited today including this grant; set on new RC grants only. */
  rcToday?: number;
};

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly walletTrxnRepo: WalletTransactionRepository,
    private readonly counterRepo: DailyCounterRepository,
    private readonly prosperity: ProsperityService,
    private readonly clock: ClockService,
    private readonly config: RemoteConfigService,
    private readonly analytics: ServerAnalyticsService,
    private readonly audit: AdminAuditService,
  ) {}

  async getBalances(userId: string): Promise<{ data: WalletBalances }> {
    const balances = await this.userService.getWalletBalances(userId);
    return { data: balances };
  }

  /** Fortune: lifetime RC earned (ECO-03), from the ledger. Public on every profile. */
  async getFortune(userId: string): Promise<number> {
    return this.walletTrxnRepo.sumAmount(userId, {
      asset: LedgerAsset.RC,
      direction: WalletTrxnDirection.CREDIT,
      sources: [...FORTUNE_SOURCES],
    });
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
        balanceBefore: row.balanceBefore ?? 0,
        balanceAfter: row.balanceAfter ?? 0,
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
    const res = await this.apply(params, WalletTrxnDirection.CREDIT);
    if (params.currency === WalletCurrency.RC && !res.idempotentReplay) {
      this.emitRcEarn(
        params.userId,
        params.source,
        res.amount,
        res.balanceAfter,
        params.referenceId,
      );
    }
    return res;
  }

  /**
   * EV-004 `currency_earn` for RC (Maulik §53 Q11): one event per new RC
   * credit, after it is committed, with the balance from the same write.
   * Never on an idempotent replay. RG earns are sent by M18 IAP.
   */
  private emitRcEarn(
    userId: string,
    source: WalletSource | string,
    amount: number,
    balanceAfter: number,
    referenceId?: string | null,
  ): void {
    if (amount <= 0) return;
    this.analytics.emit({
      name: 'currency_earn',
      userId,
      params: {
        currency: 'rc',
        source:
          EV004_SOURCE_BY_WALLET_SOURCE[source as WalletSource] ?? 'other',
        amount,
        balance_after: balanceAfter,
        mode: '',
        ref_id: referenceId ?? '',
      },
    });
  }

  async applyDebit(params: WalletApplyParams): Promise<WalletApplyResult> {
    return this.apply(params, WalletTrxnDirection.DEBIT);
  }

  private async apply(
    params: WalletApplyParams,
    direction: WalletTrxnDirection,
  ): Promise<WalletApplyResult> {
    this.assertValidAmount(params.amount);
    if (direction === WalletTrxnDirection.CREDIT) {
      assertCreditAllowed({
        userId: params.userId,
        asset: params.currency,
        source: params.source,
        amount: params.amount,
        idempotencyKey: params.idempotencyKey,
      });
    }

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
        await this.assertRgNotNegative(params);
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

      this.logger.error(`Wallet transaction failed: ${String(error)}`);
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
              await this.assertRgNotNegative(params);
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

  /**
   * M17 purchase pipeline: an RC / RG debit inside the caller's Mongo
   * transaction (balance + ledger row on `session`; a failed insert aborts
   * the caller's transaction). Debit only: a purchase never credits (CU-R1).
   * The caller refreshes the user cache after its commit
   * (`afterGrantCommit(userId, [currency])`).
   */
  async debitInSession(
    params: WalletApplyParams,
    session: ClientSession,
  ): Promise<WalletApplyResult> {
    this.assertValidAmount(params.amount);
    if (!params.idempotencyKey) {
      throw new BadRequestException(
        'A purchase debit needs an idempotency key!',
      );
    }
    const existing = await this.walletTrxnRepo.findByIdempotencyKey(
      params.idempotencyKey,
      session,
    );
    if (existing) {
      this.assertReplayOwner(existing, params.userId);
      return this.toApplyResult(existing, true);
    }
    const change = await this.userService.adjustWalletCurrency(
      params.userId,
      params.currency,
      -params.amount,
      session,
    );
    if (!change) {
      await this.assertRgNotNegative(params);
      throw new BadRequestException({
        code: params.currency === 'RC' ? 'insufficient_rc' : 'insufficient_rg',
        message: `Insufficient ${params.currency} balance!`,
      });
    }
    const row = await this.walletTrxnRepo.create(
      {
        userId: params.userId,
        currency: params.currency,
        direction: WalletTrxnDirection.DEBIT,
        amount: params.amount,
        balanceBefore: change.balanceBefore,
        balanceAfter: change.balanceAfter,
        source: params.source,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        idempotencyKey: params.idempotencyKey,
        meta: params.meta,
      },
      session,
    );
    return this.toApplyResult(row, false);
  }

  /**
   * M18b · An RG pack refund (Ashish 2026-11-23): takes the pack's full RG
   * back even when some of it was spent, so the RG balance may go negative
   * (items already bought stay). Only for source `iap` / reference
   * `iap_refund`; every other debit needs the full amount on the balance,
   * and a negative RG balance refuses them all (`RG_NEGATIVE`) until a credit
   * fills it. Idempotent by key. With `session` it joins the caller's
   * transaction (the caller then calls `afterGrantCommit`).
   */
  async clawbackRg(
    params: WalletApplyParams,
    session?: ClientSession,
  ): Promise<WalletApplyResult> {
    this.assertValidAmount(params.amount);
    if (
      params.currency !== WalletCurrency.RG ||
      params.source !== WalletSource.IAP ||
      params.referenceType !== 'iap_refund' ||
      !params.idempotencyKey
    ) {
      throw new InternalServerErrorException({
        code: 'CLAWBACK_NOT_ALLOWED',
        message: 'Only an RG pack refund may take RG below zero',
      });
    }
    const existing = await this.walletTrxnRepo.findByIdempotencyKey(
      params.idempotencyKey,
      session,
    );
    if (existing) {
      this.assertReplayOwner(existing, params.userId);
      return this.toApplyResult(existing, true);
    }
    const change = await this.userService.adjustWalletCurrency(
      params.userId,
      params.currency,
      -params.amount,
      session,
      { allowNegative: true },
    );
    if (!change) throw new NotFoundException('User do not found!');
    const row = {
      userId: params.userId,
      currency: params.currency,
      direction: WalletTrxnDirection.DEBIT,
      amount: params.amount,
      balanceBefore: change.balanceBefore,
      balanceAfter: change.balanceAfter,
      source: params.source,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      idempotencyKey: params.idempotencyKey,
      meta: params.meta,
    };
    if (session) {
      return this.toApplyResult(
        await this.walletTrxnRepo.create(row, session),
        false,
      );
    }
    try {
      return this.toApplyResult(await this.walletTrxnRepo.create(row), false);
    } catch (error) {
      // No transaction (local only): give the RG back, keep the key's row if it won.
      await this.userService.adjustWalletCurrency(
        params.userId,
        params.currency,
        params.amount,
      );
      if (this.isDuplicateIdempotencyError(error)) {
        const won = await this.walletTrxnRepo.findByIdempotencyKey(
          params.idempotencyKey,
        );
        if (won) {
          this.assertReplayOwner(won, params.userId);
          return this.toApplyResult(won, true);
        }
      }
      this.logger.error(`RG clawback failed: ${String(error)}`);
      throw new InternalServerErrorException(
        'Wallet transaction could not be recorded!',
      );
    }
  }

  /**
   * M18b: a debit the balance did not cover, while the RG balance is below
   * zero, is refused as `RG_NEGATIVE` (one rule for every RG spend: Store,
   * rentals, Battle Pass, Plates, Rename Cards, Event Sets, auction bids).
   */
  private async assertRgNotNegative(params: WalletApplyParams): Promise<void> {
    if (params.currency !== WalletCurrency.RG) return;
    let rg: number;
    try {
      rg = (await this.userService.getWalletBalances(params.userId)).totalRg;
    } catch {
      return;
    }
    if (rg < 0) throw rgNegativeError(rg);
  }

  /** BF69: the Drift Club prize RC a Captain was paid in one match. */
  async clubPrizesOfMatch(userId: string, matchId: string): Promise<number> {
    return this.walletTrxnRepo.sumAmount(userId, {
      asset: LedgerAsset.RC,
      direction: WalletTrxnDirection.CREDIT,
      sources: [WalletSource.CLUB_CHALLENGE],
      matchId,
    });
  }

  /**
   * BF69 (Anti-Cheat #12, #14): takes back RC or LXP a voided match paid, up
   * to `owed` and never below 0. Each step is one `reclaim` ledger row keyed
   * `<keyPrefix>:<taken so far>`: a step already in the ledger is counted, not
   * debited again, so a repeat or a retry after a failure never takes twice.
   */
  async takeBack(params: {
    userId: string;
    asset: LedgerAsset.RC | LedgerAsset.LXP;
    owed: number;
    /** Taken by earlier calls. */
    taken: number;
    keyPrefix: string;
    referenceType: string;
    referenceId: string;
    meta?: Record<string, unknown>;
  }): Promise<{
    taken: number;
    /** The balance before the first and after the last step of this call. */
    balanceBefore: number | null;
    balanceAfter: number | null;
  }> {
    let { taken } = params;
    let balanceBefore: number | null = null;
    let balanceAfter: number | null = null;
    let refused = 0;
    while (taken < params.owed) {
      const idempotencyKey = `${params.keyPrefix}:${taken}`;
      let step = await this.findTransactionByIdempotencyKey(idempotencyKey);
      if (!step) {
        const balance = await this.balanceOf(params.userId, params.asset);
        const amount = Math.min(params.owed - taken, balance);
        if (amount <= 0) break;
        try {
          step = await this.apply(
            {
              userId: params.userId,
              // LXP moves through the same debit; it is never spendable.
              currency: params.asset as WalletCurrency,
              amount,
              source: WalletSource.RECLAIM,
              referenceType: params.referenceType,
              referenceId: params.referenceId,
              idempotencyKey,
              meta: params.meta,
            },
            WalletTrxnDirection.DEBIT,
          );
        } catch (error) {
          // The Captain spent RC between the read and the debit: read again.
          if (error instanceof BadRequestException && ++refused < 3) continue;
          throw error;
        }
      }
      taken += step.amount;
      balanceBefore ??= step.balanceBefore;
      balanceAfter = step.balanceAfter;
    }
    return { taken, balanceBefore, balanceAfter };
  }

  private async balanceOf(
    userId: string,
    asset: LedgerAsset.RC | LedgerAsset.LXP,
  ): Promise<number> {
    const user = await this.userService.findByIdFullDoc(userId, true);
    if (!user) return 0;
    const value = asset === LedgerAsset.LXP ? user.totalXp : user.totalRc;
    return Math.max(0, value ?? 0);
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
      currency: LedgerAsset;
      direction: WalletTrxnDirection;
      amount: number;
      balanceBefore: number | null;
      balanceAfter: number | null;
    },
    idempotentReplay: boolean,
  ): WalletApplyResult {
    return {
      transactionId: String(row._id),
      currency: row.currency as WalletCurrency,
      direction: row.direction,
      amount: row.amount,
      balanceBefore: row.balanceBefore ?? 0,
      balanceAfter: row.balanceAfter ?? 0,
      idempotentReplay,
    };
  }

  // ---------------------------------------------------------------------------
  // Unified ledger grants (P1 T11, Handoff D4)
  // ---------------------------------------------------------------------------

  /**
   * Credits RC, RG, LXP, RXP or BPXP through the ledger. Idempotent by key.
   * RC from MATCH / MISSION / DAILY_BONUS / CLUB_CHALLENGE / MILESTONE is
   * multiplied by the Prosperity Index: granted = floor(base × index) (H-#4, G-12),
   * per Income line when `lines` is given: Σ floor(line × index) (Tycoon #13).
   *
   * Pass `session` to join the caller's Mongo transaction (match settlement);
   * the caller must then call `afterGrantCommit` once it commits.
   */
  async grant(
    params: LedgerGrantParams,
    session?: ClientSession,
  ): Promise<LedgerGrantResult> {
    const outcome = await this.runGrant(params, null, session);
    return this.toGrantResult(params.asset, outcome);
  }

  /**
   * Grant limited by a daily cap per Riyadh day (Drift Club 30 RC, Training
   * 150 LXP). An RC cap counts RC paid, after the Prosperity Index (Drift
   * Club #9, Tycoon #13): a prize that would pass it pays only up to the cap.
   * An LXP cap counts base LXP (unchanged). Parallel grants never pass the cap
   * (compare-and-set on `daily_counters`).
   */
  async grantCapped(
    params: LedgerCappedGrantParams,
    session?: ClientSession,
  ): Promise<LedgerCappedGrantResult> {
    if (!Number.isInteger(params.cap) || params.cap < 0) {
      throw new BadRequestException('Cap must be a whole number ≥ 0!');
    }
    const outcome = await this.runGrant(
      params,
      { capKey: params.capKey, cap: params.cap },
      session,
    );
    const today =
      outcome.today ??
      (await this.counterRepo.read(
        params.capKey,
        params.userId,
        outcome.row?.dayKey ?? this.clock.dayKey(),
      ));
    const counted =
      outcome.counted ??
      (params.asset === LedgerAsset.RC ? outcome.granted : outcome.base);
    return {
      ...this.toGrantResult(params.asset, outcome),
      cap: params.cap,
      today,
      counted,
      cut: outcome.cut ?? false,
      capped: today >= params.cap,
    };
  }

  /** Base units counted toward a daily cap today (Riyadh day), e.g. `training_lxp`. */
  async dailyCounter(capKey: string, userId: string): Promise<number> {
    return this.counterRepo.read(capKey, userId, this.clock.dayKey());
  }

  /**
   * Account purge (`daily-counters` step): cap counters only. The ledger
   * stays (Legal #3: deletion anonymises history, it does not purge it).
   */
  deleteDailyCountersByUserId(
    userId: string,
  ): Promise<{ deletedCount: number }> {
    return this.counterRepo.deleteByUserId(userId);
  }

  /** Refreshes caches and applies level-ups after grants made in the caller's transaction. */
  async afterGrantCommit(userId: string, assets: LedgerAsset[]): Promise<void> {
    if (assets.some((a) => PROJECTED.has(a))) {
      await this.userService.syncCanonicalUserCache(userId);
    }
    if (assets.includes(LedgerAsset.LXP)) {
      await this.userService.applyLevelUpsAfterXpGrant(userId);
    }
  }

  /** Player ledger, newest first (`GET /wallet/ledger`). */
  async getLedger(
    userId: string,
    query: LedgerQueryDto,
  ): Promise<{ data: LedgerListItem[]; nextCursor: string | null }> {
    const limit = query.limit ?? 20;
    const rows = await this.walletTrxnRepo.listLedger(userId, {
      asset: query.asset,
      cursor: query.cursor,
      limit,
    });
    return {
      data: rows.map((row) => ({
        id: String(row._id),
        asset: row.currency,
        direction: row.direction,
        amount: row.amount,
        base: row.base ?? null,
        prosperityIndex: row.prosperityIndex ?? null,
        balanceAfter: row.balanceAfter ?? null,
        source: row.source,
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        dayKey: row.dayKey ?? null,
        createdAt: row.createdAt,
      })),
      nextCursor:
        rows.length === limit ? String(rows[rows.length - 1]._id) : null,
    };
  }

  private async runGrant(
    params: LedgerGrantParams,
    cap: { capKey: string; cap: number } | null,
    session?: ClientSession,
  ): Promise<GrantOutcome> {
    if (!Number.isInteger(params.amount) || params.amount < 0) {
      throw new BadRequestException('Grant amount must be a whole number ≥ 0!');
    }
    if (!params.idempotencyKey) {
      throw new BadRequestException('Grant needs an idempotency key!');
    }
    if (params.lines) {
      const ok =
        params.asset === LedgerAsset.RC &&
        params.lines.every((l) => Number.isInteger(l) && l >= 0) &&
        params.lines.reduce((sum, l) => sum + l, 0) === params.amount;
      if (!ok) {
        throw new BadRequestException(
          'Income lines must be whole RC amounts ≥ 0 that add up to the amount!',
        );
      }
    }
    if (
      params.atIndex &&
      (params.asset !== LedgerAsset.RC ||
        params.lines !== undefined ||
        !Number.isInteger(params.atIndex.granted) ||
        params.atIndex.granted < 0 ||
        !(params.atIndex.index > 0))
    ) {
      throw new BadRequestException(
        'A correction needs whole RC ≥ 0 and the index it was paid with!',
      );
    }
    assertCreditAllowed({
      userId: params.userId,
      asset: params.asset,
      source: params.source,
      amount: params.amount,
      idempotencyKey: params.idempotencyKey,
      multiplier: params.multiplier,
    });
    const multiplierBp = this.lxpMultiplierBp(params);

    const existing = await this.walletTrxnRepo.findByIdempotencyKey(
      params.idempotencyKey,
      session,
    );
    if (existing) {
      this.assertReplayOwner(existing, params.userId);
      return this.replayOutcome(existing);
    }

    const at = this.clock.now();
    const ctx = {
      dayKey: this.clock.dayKey(at),
      rate: await this.rcRate(params, at),
      multiplierBp,
    };

    try {
      let outcome: GrantOutcome;
      if (session) {
        outcome = await this.writeGrant(params, cap, ctx, session);
      } else if (isMongoTransactionsEnabled()) {
        outcome = await this.walletTrxnRepo.runInTransaction((s) =>
          this.writeGrant(params, cap, ctx, s),
        );
        if (outcome.granted > 0) {
          await this.afterGrantCommit(params.userId, [params.asset]);
        }
      } else {
        outcome = await this.writeWithoutTransaction(params, cap, ctx);
        if (params.asset === LedgerAsset.LXP && outcome.granted > 0) {
          await this.userService.applyLevelUpsAfterXpGrant(params.userId);
        }
      }
      await this.alertOnRcDaily(params, ctx.dayKey, outcome);
      // Committed here unless the caller's transaction holds it (`session`):
      // those grants are item / RG grants (Store, Live Event sets), never RC.
      if (
        !session &&
        params.asset === LedgerAsset.RC &&
        !outcome.replay &&
        outcome.granted > 0
      ) {
        this.emitRcEarn(
          params.userId,
          params.source,
          outcome.granted,
          outcome.row?.balanceAfter ?? 0,
          params.referenceId,
        );
      }
      return outcome;
    } catch (error) {
      // In the caller's transaction a duplicate key aborts it: let the caller
      // retry, and the retry replays the first row.
      if (!session && this.isDuplicateIdempotencyError(error)) {
        const row = await this.walletTrxnRepo.findByIdempotencyKey(
          params.idempotencyKey,
        );
        if (row) {
          this.assertReplayOwner(row, params.userId);
          return this.replayOutcome(row);
        }
      }
      throw error;
    }
  }

  /** Cap → amount → projection → row, all on `session` (atomic in a transaction). */
  private async writeGrant(
    params: LedgerGrantParams,
    cap: { capKey: string; cap: number } | null,
    ctx: GrantContext,
    session?: ClientSession,
    preTaken?: { taken: number; total: number },
  ): Promise<GrantOutcome> {
    let base = params.amount;
    let today: number | null = null;
    let counted: number | undefined;
    let cut: boolean | undefined;
    const linesGranted = this.linesGranted(params, ctx);
    let granted = linesGranted
      ? linesGranted.reduce((sum, l) => sum + l, 0)
      : (params.atIndex?.granted ??
        this.grantedAmount(params.asset, base, ctx));
    if (cap) {
      const want = this.capWant(params, ctx);
      const taken =
        preTaken ??
        (await this.counterRepo.take(
          cap.capKey,
          params.userId,
          ctx.dayKey,
          want,
          cap.cap,
          session,
        ));
      today = taken.total;
      counted = taken.taken;
      cut = taken.taken < want;
      if (params.asset === LedgerAsset.RC) {
        // Drift Club #9 / Tycoon #13: the cap counts RC paid; partial credit
        // up to the cap. `base` stays the prize before the index.
        granted = taken.taken;
      } else {
        base = taken.taken;
        granted = this.grantedAmount(params.asset, base, ctx);
      }
    }

    const prosperityIndex = ctx.rate
      ? (ctx.rate.index_bp * ctx.rate.fine_tune_bp) / 100_000_000
      : (params.atIndex?.index ?? null);
    if (granted <= 0) {
      return {
        row: null,
        base,
        granted: 0,
        prosperityIndex,
        today,
        counted,
        cut,
        replay: false,
      };
    }

    let balanceBefore: number | null = null;
    let balanceAfter: number | null = null;
    if (PROJECTED.has(params.asset)) {
      const change = await this.userService.adjustWalletCurrency(
        params.userId,
        params.asset as 'RC' | 'RG' | 'LXP',
        granted,
        session,
      );
      if (!change) throw new NotFoundException('User do not found!');
      ({ balanceBefore, balanceAfter } = change);
    }

    // LXP stops at Level 50 (M08 B3): the projection clamps at the cap, so
    // the ledger records only what was added; nothing at the cap.
    let levelCapped = false;
    if (
      params.asset === LedgerAsset.LXP &&
      balanceBefore !== null &&
      balanceAfter !== null &&
      balanceAfter - balanceBefore < granted
    ) {
      levelCapped = true;
      granted = Math.max(balanceAfter - balanceBefore, 0);
      if (granted === 0) {
        return {
          row: null,
          base,
          granted: 0,
          prosperityIndex,
          today,
          counted,
          cut,
          replay: false,
        };
      }
    }

    const meta: Record<string, unknown> | undefined =
      levelCapped || linesGranted || cut
        ? {
            ...params.meta,
            ...(levelCapped ? { level_cap: true } : {}),
            ...(linesGranted
              ? { lines: params.lines, lines_paid: linesGranted }
              : {}),
            ...(cut ? { cap_cut: true } : {}),
          }
        : params.meta;

    try {
      const row = await this.walletTrxnRepo.create(
        {
          userId: params.userId,
          currency: params.asset,
          direction: WalletTrxnDirection.CREDIT,
          amount: granted,
          balanceBefore,
          balanceAfter,
          source: params.source,
          referenceType: params.referenceType,
          referenceId: params.referenceId,
          idempotencyKey: params.idempotencyKey,
          meta,
          dayKey: ctx.dayKey,
          seasonId: params.seasonId ?? undefined,
          capKey: cap?.capKey,
          base,
          prosperityIndex: prosperityIndex ?? undefined,
          passId: params.passId ?? undefined,
        },
        session,
      );
      const rcToday =
        params.asset === LedgerAsset.RC
          ? await this.addRcEarned(params.userId, ctx.dayKey, granted, session)
          : undefined;
      return {
        row: row.toObject(),
        base,
        granted,
        prosperityIndex,
        today,
        counted,
        cut,
        linesGranted,
        replay: false,
        rcToday,
      };
    } catch (error) {
      // No transaction: put the projected balance back before giving up.
      if (!session && PROJECTED.has(params.asset)) {
        await this.userService.adjustWalletCurrency(
          params.userId,
          params.asset as 'RC' | 'RG' | 'LXP',
          -granted,
        );
      }
      throw error;
    }
  }

  /**
   * No replica set (local dev only): same steps; the cap take is given back
   * if the ledger row cannot be written.
   */
  private async writeWithoutTransaction(
    params: LedgerGrantParams,
    cap: { capKey: string; cap: number } | null,
    ctx: GrantContext,
  ): Promise<GrantOutcome> {
    if (!cap) return this.writeGrant(params, null, ctx);

    const taken = await this.counterRepo.take(
      cap.capKey,
      params.userId,
      ctx.dayKey,
      this.capWant(params, ctx),
      cap.cap,
    );
    try {
      return await this.writeGrant(params, cap, ctx, undefined, taken);
    } catch (error) {
      await this.counterRepo.giveBack(
        cap.capKey,
        params.userId,
        ctx.dayKey,
        taken.taken,
      );
      throw error;
    }
  }

  /**
   * Tycoon #13: with Income lines, the index is applied to each line
   * separately, each rounded down (1.05: 18 → 18, 10 → 10, total 28, not 29).
   */
  private linesGranted(
    params: LedgerGrantParams,
    ctx: GrantContext,
  ): number[] | undefined {
    if (!params.lines || params.asset !== LedgerAsset.RC) return undefined;
    return params.lines.map((line) =>
      this.grantedAmount(LedgerAsset.RC, line, ctx),
    );
  }

  /**
   * What a capped grant asks of the cap counter: RC paid after the index
   * (Drift Club #9 counts RC paid), LXP in base units.
   */
  private capWant(params: LedgerGrantParams, ctx: GrantContext): number {
    if (params.asset !== LedgerAsset.RC) return params.amount;
    const lines = this.linesGranted(params, ctx);
    return lines
      ? lines.reduce((sum, l) => sum + l, 0)
      : this.grantedAmount(LedgerAsset.RC, params.amount, ctx);
  }

  private grantedAmount(
    asset: LedgerAsset,
    base: number,
    ctx: GrantContext,
  ): number {
    if (asset === LedgerAsset.RC && ctx.rate) return applyRate(base, ctx.rate);
    if (asset === LedgerAsset.LXP) {
      return Math.floor((base * ctx.multiplierBp) / 10_000);
    }
    return base;
  }

  /** H-#15: one LXP boost, the highest that applies; 1–10×. */
  private lxpMultiplierBp(params: LedgerGrantParams): number {
    const m = params.multiplier ?? 1;
    if (params.asset !== LedgerAsset.LXP && m !== 1) {
      throw new BadRequestException(`No multiplier on ${params.asset} grants!`);
    }
    if (!Number.isFinite(m) || m < 1 || m > MAX_LXP_MULTIPLIER) {
      throw new BadRequestException('LXP multiplier must be 1–10!');
    }
    return toBp(m);
  }

  private async rcRate(
    params: LedgerGrantParams,
    at: Date,
  ): Promise<ProsperityRate | null> {
    if (params.asset !== LedgerAsset.RC || params.atIndex) return null;
    const source = PROSPERITY_SOURCE_BY_WALLET_SOURCE[params.source];
    return source ? this.prosperity.indexFor(source, at) : null;
  }

  /**
   * Adds to the player's RC total for the Riyadh day (B5). In the caller's
   * transaction a failure aborts the grant; without one the grant is already
   * written, so a failure is only logged.
   */
  private async addRcEarned(
    userId: string,
    dayKey: string,
    granted: number,
    session?: ClientSession,
  ): Promise<number | undefined> {
    try {
      return await this.counterRepo.add(
        RC_EARNED_COUNTER,
        userId,
        dayKey,
        granted,
        session,
      );
    } catch (error) {
      if (session) throw error;
      this.logger.warn(`RC daily total not updated: ${String(error)}`);
      return undefined;
    }
  }

  /**
   * `rc_daily_alert` when this grant takes the day's RC above
   * `economy.rc_daily_alert` (Analytics › Alerts; once per player per day).
   * Never throws into the grant.
   */
  private async alertOnRcDaily(
    params: LedgerGrantParams,
    dayKey: string,
    outcome: GrantOutcome,
  ): Promise<void> {
    if (outcome.rcToday === undefined || outcome.granted <= 0) return;
    try {
      const { rc_daily_alert: threshold } = await this.config.get('economy');
      const before = outcome.rcToday - outcome.granted;
      if (outcome.rcToday > threshold && before <= threshold) {
        this.analytics.emit({
          name: 'rc_daily_alert',
          userId: params.userId,
          params: {
            day_key: dayKey,
            rc_today: outcome.rcToday,
            threshold,
            source: params.source,
          },
        });
      }
    } catch (error) {
      this.logger.warn(`RC daily alert check failed: ${String(error)}`);
    }
  }

  private replayOutcome(row: MongoEntity<WalletTransaction>): GrantOutcome {
    const meta = (row.meta ?? {}) as {
      lines_paid?: unknown;
      cap_cut?: unknown;
    };
    const linesPaid = Array.isArray(meta.lines_paid)
      ? (meta.lines_paid as number[])
      : undefined;
    return {
      row,
      base: row.base ?? row.amount,
      granted: row.amount,
      prosperityIndex: row.prosperityIndex ?? null,
      today: null,
      cut: meta.cap_cut === true,
      linesGranted: linesPaid,
      replay: true,
    };
  }

  private toGrantResult(
    asset: LedgerAsset,
    outcome: GrantOutcome,
  ): LedgerGrantResult {
    return {
      transactionId: outcome.row ? String(outcome.row._id) : null,
      asset,
      base: outcome.base,
      granted: outcome.granted,
      prosperityIndex: outcome.prosperityIndex,
      idempotentReplay: outcome.replay,
      ...(outcome.linesGranted ? { linesGranted: outcome.linesGranted } : {}),
    };
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's ledger rows. */
  exportLedger(userId: string): Promise<unknown[]> {
    return this.walletTrxnRepo.findForExport(userId);
  }
}

/** Convenience re-exports for callers (auction, store, admin). */
export { WalletCurrency, WalletSource, WalletTrxnDirection };
