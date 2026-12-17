import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
  ServiceUnavailableException,
  forwardRef,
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
import {
  type IapConfig,
  type IapPackConfig,
  packBonusRg,
} from '../config/keys/iap.schema';
import { pickText } from '../config/keys/localized-text';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { InboxService } from '../inbox/inbox.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { RedisService } from '../redis/redis.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { TestAccountLookup } from '../test-account/test-account.lookup';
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
import { IapReviewFlagRepository } from './repositories/iap-review-flag.repository';
import { IapReviewFlagStatus } from './schemas/iap-review-flag.schema';
import {
  RECEIPT_VALIDATOR,
  ReceiptValidatorError,
  formatOrderPrice,
  type ReceiptValidator,
  type ValidatedPurchase,
} from './validators/receipt-validator';
import { SubscriptionService } from './subscription.service';
import type {
  IapPackView,
  IapPacksView,
  IapReviewFlagView,
  IapVerifyView,
} from './types/iap.types';

const VERIFY_LOCK_TTL_MS = 30_000;
/** Play keeps voided purchases for 30 days. */
export const VOIDED_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
/** M18b (Ashish 2026-11-23): 2 or more refunds in 90 days → human review. */
export const REVIEW_REFUNDS = 2;
export const REVIEW_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

/** `{store}` in the receipt / refund copy (Ashish 2026-11-23: App Store / Google Play). */
export const STORE_NAME: Record<IapPlatform, string> = {
  [IapPlatform.GOOGLE]: 'Google Play',
};

/** RG amounts in Inbox copy: Western digits with thousands separators ("1,200", "-250"). */
export const rgText = (n: number) => n.toLocaleString('en-US');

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
  /** M19: no vault claim is ready (LOB-05). */
  NOTHING_TO_CLAIM = 'nothing_to_claim',
  /** M26d: a real-money purchase on a test account (Customer Support #21). */
  TEST_ACCOUNT_REAL_PURCHASE = 'test_account_real_purchase',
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
  nothing_to_claim: 'Nothing to claim yet',
  test_account_real_purchase:
    'Real purchases are not accepted on a test account',
};

/**
 * Which store purchases a Captain may verify (M26d; Customer Support #21,
 * Server & Backend #12):
 * - A flagged test account: store license-tester (sandbox) purchases only;
 *   a real-money purchase is refused, and the flag stays.
 * - Any other account: real purchases; a license-tester purchase only where
 *   `IAP_ALLOW_TEST_PURCHASES=true` (unchanged).
 * The store says which is which (Play `purchaseType` 0 / `testPurchase`).
 * Returns the refusal, or null when the purchase may go on.
 */
export function storePurchaseRefusal(input: {
  testAccount: boolean;
  testPurchase: boolean;
  allowTestPurchases: boolean;
}): IapErrorCode | null {
  if (input.testAccount) {
    return input.testPurchase ? null : IapErrorCode.TEST_ACCOUNT_REAL_PURCHASE;
  }
  if (input.testPurchase && !input.allowTestPurchases) {
    return IapErrorCode.TEST_PURCHASE_REFUSED;
  }
  return null;
}

export function iapError(code: IapErrorCode): HttpException {
  const body = { code, message: MESSAGES[code] };
  switch (code) {
    case IapErrorCode.GUEST_MUST_LINK:
    case IapErrorCode.TEST_ACCOUNT_REAL_PURCHASE:
      return new ForbiddenException(body);
    case IapErrorCode.PURCHASE_PENDING:
    case IapErrorCode.TOKEN_USED:
    case IapErrorCode.VERIFY_BUSY:
    case IapErrorCode.NOTHING_TO_CLAIM:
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
 * - VIP members get +10 % RG on every pack (M19; `{vip_bonus_rg}` on the
 *   receipt, 0 and hidden for non-members).
 * - Refunds / chargebacks (voided purchases, RTDN) take the pack's full RG
 *   back, even when it was spent: the RG balance may go negative, items
 *   bought stay, every RG spend is refused (`RG_NEGATIVE`) until the next
 *   pack fills the gap (M18b, Ashish 2026-11-23). Inbox note type `refund`
 *   (NT-018); 2+ refunds in 90 days flag the account for human review.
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
    private readonly reviewFlags: IapReviewFlagRepository,
    private readonly audit: AdminAuditService,
    @Inject(forwardRef(() => SubscriptionService))
    private readonly subscriptions: SubscriptionService,
    /** M26d: real purchases are refused on test accounts. */
    @Optional() private readonly testAccounts?: TestAccountLookup,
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

    const validated = await this.validate(dto, userId);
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

  /** NT-030 receipt (Currency System #7 variables) + EV-006 / EV-004; best effort, after the commit. */
  private async afterGrant(
    userId: string,
    p: IapPurchaseRow,
    cfg: IapConfig,
  ): Promise<void> {
    const rgGranted = p.rg + p.vipBonusRg;
    const balanceAfter = await this.balanceAfterGrant(userId, p);
    await this.inbox
      .write({
        userId,
        type: InboxMessageType.RECEIPT,
        sourceRef: `iap:${String(p._id)}`,
        template: 'rg_pack',
        // Currency System #7 (GDD 2026-11-25): `rg_amount` = the total RG
        // received (the pack's own bonus is part of the pack's RG, plus the
        // VIP +10 %); `bonus_rg` = the pack's own Bonus RG (RG Packs, stored in
        // `iap`); `vip_bonus_rg` = the VIP +10 % (0 when not VIP: the client
        // hides that line). Display only: the credit is `rg + vipBonusRg`.
        vars: {
          pack_name: this.packName(cfg, p),
          rg_amount: rgText(rgGranted),
          bonus_rg: rgText(this.packBonus(cfg, p)),
          vip_bonus_rg: rgText(p.vipBonusRg),
          // BF49 TC-108: NT-030 "{item} is yours. Receipt {no}: {price}." needs a price: the
          // store's when it says, else the pack's list price (USD)
          price: (await this.priceText(p)) ?? this.listPrice(cfg, p),
          store: STORE_NAME[p.platform],
          order_id: p.orderId ?? null,
          // UTC instant; the client shows it in the device's local time.
          date: (p.grantedAt ?? new Date()).toISOString(),
          balance_rg: rgText(balanceAfter),
        },
      })
      .catch((e: unknown) =>
        this.logger.warn(`iap receipt inbox not written: ${String(e)}`),
      );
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

  /** RG balance right after this purchase's credit (its ledger row), else the current one. */
  private async balanceAfterGrant(
    userId: string,
    p: IapPurchaseRow,
  ): Promise<number> {
    try {
      const row = await this.wallet.findTransactionByIdempotencyKey(
        `iap:google:${tokenHash(p.purchaseToken)}`,
      );
      if (row) return row.balanceAfter;
      return (await this.wallet.getBalances(userId)).data.totalRg;
    } catch {
      return 0;
    }
  }

  /** The pack's list price in USD (the receipt's price when the store gives none); null without one. */
  private listPrice(cfg: IapConfig, p: IapPurchaseRow): string | null {
    const usd = p.usd || (this.packOf(cfg, p)?.usd ?? 0);
    return usd > 0
      ? formatOrderPrice({ currencyCode: 'USD', amount: usd })
      : null;
  }

  /** `{price}`: what the buyer paid, in local currency as the store shows it; null when the store does not say. */
  private async priceText(p: IapPurchaseRow): Promise<string | null> {
    if (!p.orderId) return null;
    try {
      const price = await this.validator.orderPrice(p.orderId);
      return price ? formatOrderPrice(price) : null;
    } catch (error) {
      this.logger.warn(
        `iap order price unavailable record=${String(p._id)}: ${String(error)}`,
      );
      return null;
    }
  }

  private async validate(
    dto: IapVerifyDto,
    userId: string,
  ): Promise<ValidatedPurchase> {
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
    const testAccount = (await this.testAccounts?.isTest(userId)) === true;
    const refusal = storePurchaseRefusal({
      testAccount,
      testPurchase: v.isTest,
      allowTestPurchases: process.env.IAP_ALLOW_TEST_PURCHASES === 'true',
    });
    if (refusal === IapErrorCode.TEST_ACCOUNT_REAL_PURCHASE) {
      this.logger.warn(
        `IAP_REAL_PURCHASE_ON_TEST_ACCOUNT product=${dto.productId}`,
      );
    }
    if (refusal) throw iapError(refusal);
    if (testAccount && v.isTest) {
      // Maulik §88 Q6: a licence-tester purchase on a flagged test account is
      // accepted even with IAP_ALLOW_TEST_PURCHASES off. It is logged here,
      // stored with `isTest: true`, and its GA4 events carry the user property
      // `is_test_account`, so it stays out of revenue and every report / A/B
      // readout (Analytics #34).
      this.logger.log(
        `IAP_TEST_PURCHASE_ON_TEST_ACCOUNT product=${dto.productId}`,
      );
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

  /**
   * Daily: purchases refunded or charged back on the store lose their RG;
   * refunded subscription orders revoke their term (M19).
   */
  async reconcileVoided(since: Date): Promise<number> {
    const voided = await this.validator.listVoided(since);
    const packs = await this.voidTokens(
      voided.filter((v) => v.kind === 'product').map((v) => v.purchaseToken),
    );
    const subs = await this.subscriptions.voidOrders(
      voided.filter((v) => v.kind === 'subscription'),
    );
    return packs + subs;
  }

  /**
   * Takes back the RG of refunded one-time purchases (voided list or RTDN):
   * the pack's full RG, even when spent (M18b: the RG balance may go
   * negative; items bought stay), record → REFUNDED, Inbox `refund` note,
   * review flag on the 2nd refund in 90 days. Idempotent.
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
      // M18b (Ashish 2026-11-23 #1): the full RG, also when it was spent.
      const clawbackRg = fresh.rg + fresh.vipBonusRg;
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
      const refundedAt = new Date();
      const patch = {
        status: IapPurchaseStatus.REFUNDED,
        refundedAt,
        clawbackRg,
      };

      let balanceAfter: number | null = null;
      if (isMongoTransactionsEnabled()) {
        balanceAfter = await runInMongoTransaction(
          this.connection,
          async (s) => {
            const res =
              clawbackRg > 0 ? await this.wallet.clawbackRg(debit, s) : null;
            await this.repo.update(recordId, patch, s);
            return res ? res.balanceAfter : null;
          },
        );
        await this.wallet.afterGrantCommit(userId, [LedgerAsset.RG]);
      } else {
        if (clawbackRg > 0) {
          balanceAfter = (await this.wallet.clawbackRg(debit)).balanceAfter;
        }
        await this.repo.update(recordId, patch);
      }
      balanceAfter ??= (await this.wallet.getBalances(userId)).data.totalRg;
      this.logger.warn(
        `iap refunded record=${recordId} user=${userId} clawback=${clawbackRg} balance=${balanceAfter}`,
      );

      const cfg = await this.config.get('iap');
      // Ashish 2026-11-23 #2: the refund copy; below zero adds the "covers
      // this first" line (variant `rg_pack_negative`).
      await this.inbox
        .write({
          userId,
          type: InboxMessageType.REFUND,
          sourceRef: `iap:${recordId}`,
          template: balanceAfter < 0 ? 'rg_pack_negative' : 'rg_pack',
          vars: {
            store: STORE_NAME[fresh.platform],
            pack_name: this.packName(cfg, fresh),
            rg_amount: rgText(clawbackRg),
            balance_rg: rgText(balanceAfter),
            order_id: fresh.orderId ?? null,
          },
        })
        .catch((e: unknown) =>
          this.logger.warn(`iap refund inbox not written: ${String(e)}`),
        );
      if (clawbackRg > 0) {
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
      await this.reviewIfRepeated(userId, refundedAt).catch((e: unknown) =>
        this.logger.error(
          `iap review flag not written user=${userId}: ${String(e)}`,
        ),
      );
      return true;
    } finally {
      await this.redis.unlock(lockKey, lockToken).catch(() => false);
    }
  }

  // ------------------------------------------------------- review flag

  /**
   * M18b anti-fraud (Ashish 2026-11-23): 2 or more refunds in 90 days flag
   * the account for human review: one `iap_review_flags` row per Captain +
   * an admin audit row each time the count grows. No player-facing change.
   */
  private async reviewIfRepeated(userId: string, at: Date): Promise<void> {
    const refunds = await this.repo.findRefundedSince(
      userId,
      new Date(at.getTime() - REVIEW_WINDOW_MS),
    );
    if (refunds.length < REVIEW_REFUNDS) return;
    const purchaseIds = refunds.map((r) => String(r._id));
    const before = await this.reviewFlags.flag({
      userId,
      refunds90d: refunds.length,
      purchaseIds,
      at,
    });
    if (before && before.refunds90d >= refunds.length) return;
    this.logger.warn(
      `IAP_REVIEW_FLAG user=${userId} refunds_90d=${refunds.length}`,
    );
    await this.audit.record({
      target: `iap_review:${userId}`,
      before: before
        ? { status: before.status, refunds_90d: before.refunds90d }
        : null,
      after: {
        status: IapReviewFlagStatus.OPEN,
        refunds_90d: refunds.length,
        purchase_ids: purchaseIds,
      },
      reason: `${REVIEW_REFUNDS}+ RG pack refunds in 90 days: human review (M18b)`,
    });
  }

  /** Support / admin: Captains flagged for review (newest refund first). */
  async reviewFlagList(
    limit = 50,
    page = 0,
  ): Promise<{ data: IapReviewFlagView[]; total: number }> {
    const { rows, total } = await this.reviewFlags.list(
      IapReviewFlagStatus.OPEN,
      Math.min(Math.max(limit, 1), 200),
      Math.max(page, 0),
    );
    const data = await Promise.all(
      rows.map(async (r) => ({
        userId: String(r.userId),
        playerId:
          (await this.users.getPlayerIdByUserId(String(r.userId))) ?? null,
        status: r.status,
        reason: r.reason,
        refunds90d: r.refunds90d,
        purchaseIds: r.purchaseIds.map(String),
        flaggedAt: r.flaggedAt.toISOString(),
        lastRefundAt: r.lastRefundAt.toISOString(),
      })),
    );
    return { data, total };
  }

  // ------------------------------------------------------------- helpers

  /** `{pack_name}`: the pack's store name (en / ar), else the product id. */
  private packName(
    cfg: IapConfig,
    p: Pick<IapPurchaseRow, 'packId' | 'productId'>,
  ): { en: string; ar: string | null } | string {
    const pack = this.packOf(cfg, p);
    return pack ? { en: pack.name.en, ar: pack.name.ar } : p.productId;
  }

  /** `{bonus_rg}`: the pack's own Bonus RG (0 for a product no longer in the config). */
  private packBonus(
    cfg: IapConfig,
    p: Pick<IapPurchaseRow, 'packId' | 'productId'>,
  ): number {
    const pack = this.packOf(cfg, p);
    return pack ? packBonusRg(pack) : 0;
  }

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
   * Sultan's VIP Circle (+10 % RG on every pack, Currency #4): membership
   * active now (M19 subscriptions; paid or in the store's grace period).
   */
  private isVip(userId: string): Promise<boolean> {
    return this.subscriptions.vipActive(userId);
  }
}
