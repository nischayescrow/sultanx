import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { ClientSession, Connection } from 'mongoose';
import {
  isMongoTransactionsEnabled,
  runInMongoTransaction,
} from '@/common/mongo/transaction.util';
import { getContextLang } from '@/common/request-context/request-context';
import { RemoteConfigService } from '../config/config.service';
import { type IapConfig, type IapPackConfig } from '../config/keys/iap.schema';
import { pickText } from '../config/keys/localized-text';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { InboxService } from '../inbox/inbox.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { RedisService } from '../redis/redis.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserService } from '../user/user.service';
import { WalletService } from '../wallet/wallet.service';
import {
  LedgerAsset,
  WalletCurrency,
  WalletSource,
} from '../wallet/types/wallet.type';
import { IapVerifyDto } from './dto/iap.dto';
import {
  IapPurchaseRepository,
  type IapPurchaseRow,
} from './repositories/iap-purchase.repository';
import { IapPlatform, IapPurchaseStatus } from './schemas/iap-purchase.schema';
import {
  RECEIPT_VALIDATOR,
  ReceiptValidatorError,
  type ReceiptValidator,
  type ValidatedPurchase,
} from './validators/receipt-validator';
import type {
  IapPackView,
  IapPacksView,
  IapVerifyView,
} from './types/iap.types';

const VERIFY_LOCK_TTL_MS = 30_000;
/** Play keeps voided purchases for 30 days. */
export const VOIDED_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

/** Error codes the client branches on (STO-14 states; client note §3). */
export enum IapErrorCode {
  GUEST_MUST_LINK = 'guest_must_link',
  UNKNOWN_PRODUCT = 'unknown_product',
  PURCHASE_PENDING = 'purchase_pending',
  PURCHASE_INVALID = 'purchase_invalid',
  TEST_PURCHASE_REFUSED = 'test_purchase_refused',
  ACCOUNT_MISMATCH = 'account_mismatch',
  TOKEN_USED = 'token_used',
  VERIFY_BUSY = 'verify_busy',
  IAP_NOT_CONFIGURED = 'iap_not_configured',
  STORE_UNAVAILABLE = 'store_unavailable',
  GRANT_FAILED = 'grant_failed',
}

const MESSAGES: Record<IapErrorCode, string> = {
  guest_must_link: 'Link your account to buy',
  unknown_product: 'This pack is not sold',
  purchase_pending: 'The payment is still pending',
  purchase_invalid: 'The store did not confirm this purchase',
  test_purchase_refused: 'Test purchases are not accepted here',
  account_mismatch: 'This purchase belongs to another account',
  token_used: 'This purchase was already used',
  verify_busy: 'This purchase is being checked',
  iap_not_configured: 'Purchases are not available yet',
  store_unavailable: 'The store could not be reached; try again',
  grant_failed: 'The Royal Gold could not be added; try again',
};

export function iapError(code: IapErrorCode): HttpException {
  const body = { code, message: MESSAGES[code] };
  switch (code) {
    case IapErrorCode.GUEST_MUST_LINK:
      return new ForbiddenException(body);
    case IapErrorCode.PURCHASE_PENDING:
    case IapErrorCode.TOKEN_USED:
    case IapErrorCode.VERIFY_BUSY:
      return new ConflictException(body);
    case IapErrorCode.IAP_NOT_CONFIGURED:
    case IapErrorCode.STORE_UNAVAILABLE:
      return new ServiceUnavailableException(body);
    case IapErrorCode.GRANT_FAILED:
      return new InternalServerErrorException(body);
    default:
      return new BadRequestException(body);
  }
}

/** The obfuscatedAccountId the client sets in the billing flow: SHA-256 hex of the player id. */
export function obfuscatedAccountIdFor(playerId: string): string {
  return createHash('sha256').update(playerId).digest('hex');
}

const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** VIP +10 % on a pack (Currency #4), rounded like the board (Math.round). */
export function vipBonusOf(rg: number, pct: number): number {
  return Math.round((rg * pct) / 100);
}

/**
 * M18 · Payments: real-money RG packs through Google Play (Currency System ›
 * RG Packs; Store Design #4). Ported from the old `feature/newStore` iap
 * module onto the gdd-build ledger.
 *
 * - The server validates every receipt (`ReceiptValidator`); the client
 *   never grants and never sends an amount.
 * - RG is granted through the ledger (source `iap`), exactly once per
 *   purchase token: unique token record + ledger idempotency key, the grant
 *   and the record update in one Mongo transaction when transactions are on.
 *   RC is never credited (the ledger refuses RC from `iap`: SEV-1).
 * - Guests must link first (Authentication; M02 `accountLinked`).
 * - Refunds / chargebacks (voided purchases, RTDN) take the RG back (as much
 *   as is left: balances never go negative) and write the Inbox note
 *   (type `refund` → NT-018).
 */
@Injectable()
export class IapService {
  private readonly logger = new Logger(IapService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly repo: IapPurchaseRepository,
    @Inject(RECEIPT_VALIDATOR) private readonly validator: ReceiptValidator,
    private readonly config: RemoteConfigService,
    private readonly wallet: WalletService,
    private readonly providers: UserAuthProviderService,
    private readonly users: UserService,
    private readonly inbox: InboxService,
    private readonly analytics: ServerAnalyticsService,
    private readonly redis: RedisService,
  ) {}

  // ------------------------------------------------------------- STO-14

  /** GET /iap/packs: the RG pack ladder for STO-14 (no prices: the client shows the store's). */
  async packs(userId: string): Promise<{ data: IapPacksView }> {
    const [cfg, linked, vip] = await Promise.all([
      this.config.get('iap'),
      this.accountLinked(userId),
      this.isVip(userId),
    ]);
    const lang = getContextLang(userId) ?? Language.ENGLISH;
    const packs: IapPackView[] = cfg.packs
      .filter((p) => p.enabled)
      .map((p) => ({
        id: p.id,
        name: pickText(p.name, lang),
        productId: p.product_id,
        rg: p.rg,
        bonusPct: p.bonus_pct,
        flag: p.flag,
        vipBonusRg: vip ? vipBonusOf(p.rg, cfg.vip_bonus_pct) : 0,
      }));
    return {
      data: {
        store: 'google_play',
        accountLinked: linked,
        vip,
        vipBonusPct: cfg.vip_bonus_pct,
        obfuscatedAccountId: linked
          ? obfuscatedAccountIdFor(
              (await this.users.getPlayerIdByUserId(userId)) ?? '',
            )
          : null,
        packs,
      },
    };
  }

  /**
   * POST /iap/google/verify: validate a Google Play purchase and grant its RG
   * once. Safe to call again with the same token (replay: nothing granted,
   * `replayed: true`), which is how the client finishes a purchase after a
   * crash or on the next launch.
   */
  async verifyGoogle(
    userId: string,
    dto: IapVerifyDto,
  ): Promise<{ data: IapVerifyView }> {
    const lockKey = `iap:lock:google:${tokenHash(dto.purchaseToken)}`;
    const lockToken = randomUUID();
    if (!(await this.redis.tryLock(lockKey, lockToken, VERIFY_LOCK_TTL_MS))) {
      throw iapError(IapErrorCode.VERIFY_BUSY);
    }
    try {
      return { data: await this.verifyLocked(userId, dto) };
    } finally {
      await this.redis.unlock(lockKey, lockToken).catch(() => false);
    }
  }

  private async verifyLocked(
    userId: string,
    dto: IapVerifyDto,
  ): Promise<IapVerifyView> {
    const existing = await this.repo.findByToken(
      IapPlatform.GOOGLE,
      dto.purchaseToken,
    );
    if (existing && String(existing.userId) !== userId) {
      throw iapError(IapErrorCode.TOKEN_USED);
    }
    if (existing && existing.status !== IapPurchaseStatus.PENDING) {
      // Already granted (or refunded since): nothing more; acknowledge again if needed.
      if (existing.status === IapPurchaseStatus.GRANTED) {
        await this.acknowledge(existing);
      }
      return this.view(userId, existing, true);
    }

    if (!(await this.accountLinked(userId))) {
      throw iapError(IapErrorCode.GUEST_MUST_LINK);
    }

    const cfg = await this.config.get('iap');
    // Every configured pack grants, also one live ops has just hidden: the
    // Captain has paid. A product the config does not know is never acknowledged
    // (Play refunds it after 3 days).
    const pack = cfg.packs.find((p) => p.product_id === dto.productId);
    if (existing && existing.productId !== dto.productId) {
      throw iapError(IapErrorCode.TOKEN_USED);
    }
    if (!existing && !pack) throw iapError(IapErrorCode.UNKNOWN_PRODUCT);

    const validated = await this.validate(dto);
    await this.assertBelongsToPlayer(userId, validated);

    const record =
      existing ??
      (await this.repo.createPending({
        userId,
        platform: IapPlatform.GOOGLE,
        purchaseToken: dto.purchaseToken,
        productId: dto.productId,
        packId: pack!.id,
        orderId: validated.orderId ?? undefined,
        rg: pack!.rg,
        vipBonusRg: (await this.isVip(userId))
          ? vipBonusOf(pack!.rg, cfg.vip_bonus_pct)
          : 0,
        usd: pack!.usd,
        isFirst: (await this.repo.countSettled(userId)) === 0,
        isTest: validated.isTest,
      }));
    if (!record) throw iapError(IapErrorCode.VERIFY_BUSY);

    const granted = await this.grant(userId, record);
    await this.acknowledge(granted);
    await this.afterGrant(userId, granted, cfg);
    return this.view(userId, granted, false);
  }

  /** Ledger credit (source `iap`) + record → GRANTED; one transaction when available. */
  private async grant(
    userId: string,
    record: IapPurchaseRow,
  ): Promise<IapPurchaseRow> {
    const recordId = String(record._id);
    const amount = record.rg + record.vipBonusRg;
    const credit = (session?: ClientSession) =>
      this.wallet.grant(
        {
          userId,
          asset: LedgerAsset.RG,
          amount,
          source: WalletSource.IAP,
          idempotencyKey: `iap:google:${tokenHash(record.purchaseToken)}`,
          referenceType: 'iap_purchase',
          referenceId: recordId,
          meta: {
            productId: record.productId,
            packId: record.packId,
            orderId: record.orderId ?? null,
            vipBonusRg: record.vipBonusRg,
          },
        },
        session,
      );
    const done = (transactionId: string | null) => ({
      status: IapPurchaseStatus.GRANTED,
      walletTransactionId: transactionId ?? undefined,
      grantedAt: new Date(),
    });

    try {
      let updated: IapPurchaseRow | null;
      if (isMongoTransactionsEnabled()) {
        updated = await runInMongoTransaction(this.connection, async (s) => {
          const res = await credit(s);
          return this.repo.update(recordId, done(res.transactionId), s);
        });
        await this.wallet.afterGrantCommit(userId, [LedgerAsset.RG]);
      } else {
        // No replica set (local only): the ledger key makes the credit
        // idempotent; a crash before the update is finished by the next verify.
        const res = await credit();
        updated = await this.repo.update(recordId, done(res.transactionId));
      }
      if (!updated) throw new Error('purchase record vanished');
      return updated;
    } catch (error) {
      // The Captain paid: the record stays PENDING and the next verify finishes it.
      this.logger.error(
        `iap grant failed record=${recordId}: ${String(error)}`,
      );
      if (error instanceof HttpException && error.getStatus() < 500) {
        throw error;
      }
      throw iapError(IapErrorCode.GRANT_FAILED);
    }
  }

  /** NT-030 receipt + EV-006 / EV-004; best effort, after the commit. */
  private async afterGrant(
    userId: string,
    p: IapPurchaseRow,
    cfg: IapConfig,
  ): Promise<void> {
    const rgGranted = p.rg + p.vipBonusRg;
    await this.inbox
      .write({
        userId,
        type: InboxMessageType.RECEIPT,
        sourceRef: `iap:${String(p._id)}`,
        template: 'rg_pack',
      })
      .catch((e: unknown) =>
        this.logger.warn(`iap receipt inbox not written: ${String(e)}`),
      );
    let balanceAfter = 0;
    try {
      balanceAfter = (await this.wallet.getBalances(userId)).data.totalRg;
    } catch {
      /* analytics only */
    }
    this.analytics.emit({
      name: 'iap_purchase',
      userId,
      params: {
        sku: p.productId,
        pillar: 'rg_pack',
        usd: p.usd || (this.packOf(cfg, p)?.usd ?? 0),
        rg_granted: rgGranted,
        is_first: p.isFirst,
        store: 'google_play',
      },
    });
    this.analytics.emit({
      name: 'currency_earn',
      userId,
      params: {
        currency: 'rg',
        source: 'pack',
        amount: rgGranted,
        balance_after: balanceAfter,
        mode: '',
        ref_id: String(p._id),
      },
    });
  }

  private async validate(dto: IapVerifyDto): Promise<ValidatedPurchase> {
    let v: ValidatedPurchase;
    try {
      v = await this.validator.validateProduct(
        dto.productId,
        dto.purchaseToken,
      );
    } catch (error) {
      throw this.validatorFailure(error);
    }
    if (v.state === 'pending') throw iapError(IapErrorCode.PURCHASE_PENDING);
    if (v.state !== 'purchased') throw iapError(IapErrorCode.PURCHASE_INVALID);
    if (v.isTest && process.env.IAP_ALLOW_TEST_PURCHASES !== 'true') {
      throw iapError(IapErrorCode.TEST_PURCHASE_REFUSED);
    }
    return v;
  }

  private validatorFailure(error: unknown): HttpException {
    if (error instanceof ReceiptValidatorError) {
      if (error.reason === 'not_configured') {
        this.logger.warn(`iap validator not configured: ${error.message}`);
        return iapError(IapErrorCode.IAP_NOT_CONFIGURED);
      }
      if (error.reason === 'invalid_token') {
        return iapError(IapErrorCode.PURCHASE_INVALID);
      }
    }
    this.logger.error(`iap validation unavailable: ${String(error)}`);
    return iapError(IapErrorCode.STORE_UNAVAILABLE);
  }

  /**
   * When the client passed obfuscatedAccountId (SHA-256 of the player id) to
   * the billing flow, the token must belong to this Captain.
   */
  private async assertBelongsToPlayer(
    userId: string,
    v: Pick<ValidatedPurchase, 'obfuscatedAccountId'>,
  ): Promise<void> {
    if (!v.obfuscatedAccountId) return;
    const playerId = (await this.users.getPlayerIdByUserId(userId)) ?? '';
    if (v.obfuscatedAccountId !== obfuscatedAccountIdFor(playerId)) {
      throw iapError(IapErrorCode.ACCOUNT_MISMATCH);
    }
  }

  /** Acknowledge on the store (Play refunds after 3 days without it). Retried on replay and by the daily job. */
  private async acknowledge(p: IapPurchaseRow): Promise<void> {
    if (p.acknowledgedAt) return;
    try {
      await this.validator.acknowledgeProduct(p.productId, p.purchaseToken);
      await this.repo.update(String(p._id), { acknowledgedAt: new Date() });
    } catch (error) {
      this.logger.warn(
        `iap acknowledge failed record=${String(p._id)}: ${String(error)}`,
      );
    }
  }

  /** Daily job: acknowledgements that failed earlier. */
  async retryAcknowledge(limit = 100): Promise<number> {
    const rows = await this.repo.findUnacknowledged(limit);
    for (const row of rows) await this.acknowledge(row);
    return rows.length;
  }

  private async view(
    userId: string,
    p: IapPurchaseRow,
    replayed: boolean,
  ): Promise<IapVerifyView> {
    const b = (await this.wallet.getBalances(userId)).data;
    return {
      purchaseId: String(p._id),
      productId: p.productId,
      packId: p.packId,
      status: p.status,
      rg: p.rg,
      vipBonusRg: p.vipBonusRg,
      rgGranted:
        p.status === IapPurchaseStatus.PENDING ? 0 : p.rg + p.vipBonusRg,
      balances: { rc: b.totalRc, rg: b.totalRg },
      replayed,
    };
  }

  // ------------------------------------------------------------- refunds

  /** Daily: purchases refunded or charged back on the store lose their RG. */
  async reconcileVoided(since: Date): Promise<number> {
    const voided = await this.validator.listVoided(since);
    return this.voidTokens(
      voided.filter((v) => v.kind === 'product').map((v) => v.purchaseToken),
    );
  }

  /**
   * Takes back the RG of refunded one-time purchases (voided list or RTDN):
   * as much as is left (balances never go negative; the rest is recorded as
   * `owedRg`), record → REFUNDED, Inbox `refund` note. Idempotent.
   */
  async voidTokens(purchaseTokens: string[]): Promise<number> {
    const rows = await this.repo.findGrantedByTokens(
      IapPlatform.GOOGLE,
      purchaseTokens,
    );
    let done = 0;
    for (const row of rows) {
      if (await this.revoke(row)) done++;
    }
    return done;
  }

  private async revoke(row: IapPurchaseRow): Promise<boolean> {
    const lockKey = `iap:lock:google:${tokenHash(row.purchaseToken)}`;
    const lockToken = randomUUID();
    if (!(await this.redis.tryLock(lockKey, lockToken, VERIFY_LOCK_TTL_MS))) {
      throw new Error(`iap revoke busy record=${String(row._id)}`);
    }
    try {
      const fresh = await this.repo.findByToken(
        IapPlatform.GOOGLE,
        row.purchaseToken,
      );
      if (!fresh || fresh.status !== IapPurchaseStatus.GRANTED) return false;
      const userId = String(fresh.userId);
      const recordId = String(fresh._id);
      const granted = fresh.rg + fresh.vipBonusRg;
      const balance = (await this.wallet.getBalances(userId)).data.totalRg;
      const clawbackRg = Math.min(granted, Math.max(balance, 0));
      const owedRg = granted - clawbackRg;
      const debit = {
        userId,
        currency: WalletCurrency.RG,
        amount: clawbackRg,
        source: WalletSource.IAP,
        referenceType: 'iap_refund',
        referenceId: recordId,
        idempotencyKey: `iap:void:google:${tokenHash(fresh.purchaseToken)}`,
        meta: { productId: fresh.productId, orderId: fresh.orderId ?? null },
      };
      const patch = {
        status: IapPurchaseStatus.REFUNDED,
        refundedAt: new Date(),
        clawbackRg,
        owedRg,
      };

      if (isMongoTransactionsEnabled()) {
        await runInMongoTransaction(this.connection, async (s) => {
          if (clawbackRg > 0) await this.wallet.debitInSession(debit, s);
          await this.repo.update(recordId, patch, s);
        });
        await this.wallet.afterGrantCommit(userId, [LedgerAsset.RG]);
      } else {
        if (clawbackRg > 0) await this.wallet.applyDebit(debit);
        await this.repo.update(recordId, patch);
      }
      this.logger.warn(
        `iap refunded record=${recordId} user=${userId} clawback=${clawbackRg} owed=${owedRg}`,
      );

      const cfg = await this.config.get('iap');
      const pack = this.packOf(cfg, fresh);
      await this.inbox
        .write({
          userId,
          type: InboxMessageType.REFUND,
          sourceRef: `iap:${recordId}`,
          template: 'rg_pack',
          vars: {
            pack_name: pack
              ? { en: pack.name.en, ar: pack.name.ar }
              : fresh.productId,
            rg: clawbackRg,
          },
        })
        .catch((e: unknown) =>
          this.logger.warn(`iap refund inbox not written: ${String(e)}`),
        );
      if (clawbackRg > 0) {
        let balanceAfter = 0;
        try {
          balanceAfter = (await this.wallet.getBalances(userId)).data.totalRg;
        } catch {
          /* analytics only */
        }
        this.analytics.emit({
          name: 'currency_spend',
          userId,
          params: {
            currency: 'RG',
            sink: 'other',
            item_id: fresh.productId,
            rarity: '',
            amount: clawbackRg,
            balance_after: balanceAfter,
            deal_id: '',
            instrument: '',
            discount_pct: 0,
          },
        });
      }
      return true;
    } finally {
      await this.redis.unlock(lockKey, lockToken).catch(() => false);
    }
  }

  // ------------------------------------------------------------- helpers

  private packOf(
    cfg: IapConfig,
    p: Pick<IapPurchaseRow, 'packId' | 'productId'>,
  ): IapPackConfig | undefined {
    return (
      cfg.packs.find((x) => x.id === p.packId) ??
      cfg.packs.find((x) => x.product_id === p.productId)
    );
  }

  /** Authentication / M02: any active provider other than Guest. */
  private async accountLinked(userId: string): Promise<boolean> {
    const docs = await this.providers.findActiveByUserId(userId, {
      authType: 1,
    });
    return docs.some((p) => p.authType !== AuthType.GUEST);
  }

  /**
   * Sultan's VIP Circle (+10 % RG on every pack, Currency #4). Membership is
   * M19 (subscriptions); until then nobody is a member.
   */
  private isVip(userId: string): Promise<boolean> {
    void userId;
    return Promise.resolve(false);
  }
}
