import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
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
import { CATALOG_BY_CODE } from '../catalog/catalog.data';
import { ClockService } from '../clock/clock.service';
import { riyadhDateText, riyadhDayKey } from '../clock/clock.util';
import { RemoteConfigService } from '../config/config.service';
import { pickText } from '../config/keys/localized-text';
import {
  subscriptionProductById,
  VAULT_KINDS,
  type SubscriptionKind,
  type SubscriptionProductConfig,
  type SubscriptionsConfig,
} from '../config/keys/subscriptions.schema';
import { AbHooksService, type AbArm } from '../ab-hooks/ab-hooks.service';
import { countryCodeOf } from '../config/ab-hooks';
import { AB_EX013_GEOS } from '../config/keys/ab.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { InboxService } from '../inbox/inbox.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { NotifTriggerService } from '../notif/notif-trigger.service';
import {
  NotifSchedulerService,
  type SubscriptionAudience,
  type VaultReminderDue,
} from '../notif/notif-scheduler.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { GarageEquipService } from '../player-inventory/garage-equip.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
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
  IapErrorCode,
  STORE_NAME,
  iapError,
  obfuscatedAccountIdFor,
  rgText,
  storePurchaseRefusal,
} from './iap.service';
import { TestAccountLookup } from '../test-account/test-account.lookup';
import {
  SubscriptionCardRepository,
  SubscriptionRepository,
  type SubscriptionRow,
} from './repositories/subscription.repository';
import { IapPlatform } from './schemas/iap-purchase.schema';
import {
  ENTITLED_STATES,
  LAPSED_STATES,
  PAID_STATES,
  SubscriptionState,
  type SubscriptionTerm,
} from './schemas/subscription.schema';
import {
  type ClaimTerm,
  claimableNow,
  claimsBanked,
  nextClaimAt,
  offerCardDecision,
  orderIndex,
  ordersUpTo,
  seasonMonthOf,
  seasonShownOf,
  termDaysLeft,
  termPaid,
} from './subscription.rules';
import {
  SubscriptionRewardService,
  VIP_SOURCE,
} from './subscription-reward.service';
import {
  RECEIPT_VALIDATOR,
  ReceiptValidatorError,
  formatOrderPrice,
  type ReceiptValidator,
  type StoreOrder,
  type ValidatedSubscription,
  type VoidedPurchase,
} from './validators/receipt-validator';
import type {
  MemberRewardView,
  SubscriptionCardView,
  SubscriptionHoldingView,
  SubscriptionProductView,
  SubscriptionsView,
  VaultClaimView,
  VaultView,
} from './types/subscription.types';

const LOCK_TTL_MS = 30_000;

/** Another claim moved the term first (the transaction rolls back). */
class VaultClaimRaced extends Error {}
const RESYNC_BATCH = 200;
const RESYNC_STALE_MS = 60 * 60 * 1000;
/**
 * BF70 · TC-110 (user 2026-12-17): plans that ended in the last 60 days are
 * paid what they missed too (Play forgets a token 60 days after its end).
 */
const MISSED_ORDERS_MS = 60 * 24 * 60 * 60 * 1000;
/** BF70: store questions per re-read (it holds the token's lock); the hourly job asks the rest. */
const MISSED_ORDERS_PER_RUN = 12;
/**
 * BF53 · TC-378 / 379 / 380: a Captain's own reads (Store, Lobby, claim)
 * re-read a row from the store when its state is due to change (past its
 * expiry, or in grace / on hold / paused), at most once a minute per row,
 * so a renewal, a grace period or a fixed payment shows without the RTDN
 * push. The read waits at most this long for the store; past it the stored
 * state answers and the re-read finishes in the background.
 */
const RECHECK_MIN_MS = 60 * 1000;
const RECHECK_BUDGET_MS = 4000;
const RECHECK_STATES: readonly SubscriptionState[] = [
  SubscriptionState.GRACE,
  SubscriptionState.ON_HOLD,
  SubscriptionState.PAUSED,
];

/** BF53: the store may have moved this row on since the last read (see RECHECK_MIN_MS). */
export function recheckDue(
  row: Pick<
    SubscriptionRow,
    'platform' | 'state' | 'expiresAt' | 'replacedByToken' | 'lastSyncedAt'
  >,
  now: Date,
): boolean {
  if (row.replacedByToken || row.platform !== IapPlatform.GOOGLE) return false;
  const synced = row.lastSyncedAt ? new Date(row.lastSyncedAt).getTime() : 0;
  if (now.getTime() - synced < RECHECK_MIN_MS) return false;
  if (RECHECK_STATES.includes(row.state)) return true;
  return ENTITLED_STATES.includes(row.state) && new Date(row.expiresAt) <= now;
}
/** Priority support first response (Customer Support #2; Subscriptions #9). */
export const VIP_SUPPORT_HOURS = 24;
/** BF15 · NT-039 VIP variant CTA "View VIP" → Store › VIP (STO-22). */
export const VIP_REFUND_DEEPLINK = 'sultanx://store/vip';

/**
 * BF70: a VIP renewal / end push opens Store › VIP, as its Inbox message does;
 * a vault's keeps the NT-005 link (`house/subscriptions` = Store › Vaults).
 */
const vipLink = (kind: SubscriptionKind): { deeplink?: string } =>
  kind === 'vip' ? { deeplink: VIP_REFUND_DEEPLINK } : {};

const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** Store states with access (paid, or in the store's grace period). */
export function isEntitled(
  row: Pick<SubscriptionRow, 'state' | 'expiresAt' | 'replacedByToken'>,
  now: Date,
): boolean {
  return (
    !row.replacedByToken &&
    ENTITLED_STATES.includes(row.state) &&
    new Date(row.expiresAt) > now
  );
}

/** Start of the billing period that ends at `end` (one week / one calendar month). */
function periodStartOf(
  product: Pick<SubscriptionProductConfig, 'period'>,
  end: Date,
): Date {
  const d = new Date(end);
  if (product.period === 'week') d.setUTCDate(d.getUTCDate() - 7);
  else d.setUTCMonth(d.getUTCMonth() - 1);
  return d;
}

/**
 * BF15b · #19 / #20: the renewal a vault in grace waits on. Its unpaid term
 * when the store already showed that order; otherwise a stand-in that starts
 * where the last paid term ended and runs to the grace end, exactly as the
 * paid renewal will (`newTerm`), so the Lobby can show the saved claims.
 */
function graceTerm(
  rows: SubscriptionRow[],
  terms: SubscriptionTerm[],
  product: SubscriptionProductConfig,
  now: Date,
): ClaimTerm & { dailyRg: number } {
  const unpaid = terms
    .filter((t) => !t.revokedAt && !termPaid(t) && !t.paymentFailedAt)
    .sort((a, b) => +new Date(b.startAt) - +new Date(a.startAt))[0];
  if (unpaid) return unpaid;
  const row =
    rows.find(
      (r) => r.state === SubscriptionState.GRACE && !r.replacedByToken,
    ) ?? rows[0];
  const lastEnd = Math.max(
    0,
    ...(row?.terms ?? [])
      .filter((t) => !t.revokedAt && termPaid(t))
      .map((t) => new Date(t.endAt).getTime()),
  );
  return {
    startAt: new Date(lastEnd || now.getTime()),
    endAt: new Date(row ? new Date(row.expiresAt).getTime() : now.getTime()),
    claims: product.claims,
    claimed: 0,
    dailyRg: product.daily_rg,
    awaitingPayment: true,
  };
}

/** The stored store state gives access (not replaced). Time is not checked: see `isEntitled`. */
function hadAccess(
  row: Pick<SubscriptionRow, 'state' | 'replacedByToken'>,
): boolean {
  return !row.replacedByToken && ENTITLED_STATES.includes(row.state);
}

/** NT-005 lapse line (Notifications Copy examples). */
const LAPSE_EFFECT: Record<SubscriptionKind, string> = {
  falcon: 'Vault claims have stopped.',
  royal: 'Vault claims have stopped.',
  vip: 'VIP frame and title are greyed out.',
};

/**
 * BF53 · TC-896: LOB-08e boxes. VIP = the board's text (Inbox-Master
 * "lapse"); vaults = Subscriptions #15 / #18 (the board draws VIP only).
 */
const LAPSE_BOXES: Record<
  SubscriptionKind,
  { kept: string; greyed: string | null; stopped: string }
> = {
  vip: {
    kept: 'Member cars and monthly accessories you already received.',
    greyed:
      'VIP Name Frame and VIP Title stay in your collection, but you cannot equip them. The slot returns to your previous item.',
    stopped:
      'Profile insights, the +10% pack bonus, early plate bidding and priority support.',
  },
  falcon: {
    kept: 'Royal Gold you already received. Banked claims from paid days stay claimable and arrive in one claim.',
    greyed: null,
    stopped: 'Vault claims. No new daily claims start.',
  },
  royal: {
    kept: 'Royal Gold you already received. Banked claims from paid days stay claimable and arrive in one claim.',
    greyed: null,
    stopped: 'Vault claims. No new daily claims start.',
  },
};

/** LOB-08d / 08e Plan row: "Falcon Vault · $4.99 per week" (the store price when it is known). */
function planText(
  product: SubscriptionProductConfig,
  price: string | null,
): string {
  const cycle = product.period === 'week' ? 'weekly' : 'monthly';
  return `${product.name.en} · ${price ? `${price} per ${product.period}` : cycle}`;
}

/**
 * M19 · Subscriptions: Falcon Vault, Royal Vault, Sultan's VIP Circle
 * (Subscriptions #1–16; Currency #4; Store Design #4; Server & Backend #13).
 *
 * - The store is the billing authority: the client sends only the product
 *   id and the purchase token (verify), Play's RTDN push and an hourly
 *   re-read keep the state; the server never trusts a client amount.
 * - One term per paid order. A vault term grants its instant RG once (ledger
 *   key per order) and 6 / 30 daily claims; unclaimed days bank and arrive
 *   in one claim, also after the term ended (user 2026-11-25). VIP terms
 *   grant the season's member rewards (SubscriptionRewardService).
 * - No subscription ever credits RC: vault RG goes through the ledger with
 *   source `vault` (RG-only; the ledger refuses RC from purchase sources).
 * - A refunded term (voided order) takes back what it granted: vault RG
 *   (instant + claimed, the balance may go below 0 like RG packs; NT-039
 *   note), VIP car + kit + accessory (R16). When it is the current term the
 *   perks end at once (`revoked`).
 * - Lapse (expired / on hold / paused / revoked): NT-005 lapse notice once;
 *   VIP frame / title revert in the Garage (Garage #8).
 */
@Injectable()
export class SubscriptionService implements OnModuleInit, SubscriptionAudience {
  private readonly logger = new Logger(SubscriptionService.name);
  /** BF53: one store re-check per Captain at a time on this instance (the Lobby asks twice at once). */
  private readonly rechecks = new Map<string, Promise<void>>();

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly repo: SubscriptionRepository,
    private readonly cards: SubscriptionCardRepository,
    @Inject(RECEIPT_VALIDATOR) private readonly validator: ReceiptValidator,
    private readonly config: RemoteConfigService,
    private readonly wallet: WalletService,
    private readonly providers: UserAuthProviderService,
    private readonly users: UserService,
    private readonly inbox: InboxService,
    private readonly notif: NotifTriggerService,
    private readonly analytics: ServerAnalyticsService,
    private readonly redis: RedisService,
    private readonly clock: ClockService,
    private readonly rewards: SubscriptionRewardService,
    @Inject(forwardRef(() => GarageEquipService))
    private readonly garage: GarageEquipService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly inventory: PlayerInventoryService,
    @Optional()
    @Inject(forwardRef(() => NotifSchedulerService))
    private readonly scheduler?: NotifSchedulerService,
    // BF16 (PC-2): EX-013 Falcon Vault price arm (which Play product is offered).
    @Optional() private readonly abHooks?: AbHooksService,
    /** M26d: real purchases are refused on test accounts. */
    @Optional() private readonly testAccounts?: TestAccountLookup,
  ) {}

  /** BF15: NT-004 / NT-020 audiences for the notification scheduler. */
  onModuleInit(): void {
    this.scheduler?.setSubscriptionAudience(this);
  }

  // ------------------------------------------- BF15 · NT-004 / NT-020

  /** NT-004: Captains with a paid, auto-renewing vault (cancelled-pending and grace excluded). */
  vaultHolders(after: string | null, limit: number): Promise<string[]> {
    return this.repo.userPage(
      VAULT_KINDS,
      [SubscriptionState.ACTIVE],
      this.clock.now(),
      after,
      limit,
    );
  }

  /**
   * NT-004 per Captain: the vaults whose claim is ready today and not taken
   * today (Notifications Triggers: "sub_status has falcon/royal", excluded
   * "Claimed; cancelled-pending subs excluded"). A vault in grace has no
   * claim to take (#19), so it is not counted. `rg_daily` adds the vaults.
   */
  async vaultReminders(
    userIds: string[],
    now: Date,
  ): Promise<VaultReminderDue[]> {
    const [cfg, rows] = await Promise.all([
      this.config.get('subscriptions'),
      this.repo.findByUsers(userIds, VAULT_KINDS),
    ]);
    const today = riyadhDayKey(now);
    const byUser = new Map<string, SubscriptionRow[]>();
    for (const r of rows) {
      const u = String(r.userId);
      byUser.set(u, [...(byUser.get(u) ?? []), r]);
    }
    const out: VaultReminderDue[] = [];
    for (const userId of userIds) {
      const mine = byUser.get(userId) ?? [];
      // Per vault: the current paid term with today's claim still open.
      const due: { kind: SubscriptionKind; term: SubscriptionTerm }[] = [];
      for (const kind of VAULT_KINDS) {
        const ofKind = mine.filter((r) => r.kind === kind);
        const open = ofKind.find(
          (r) =>
            r.state === SubscriptionState.ACTIVE &&
            r.autoRenewing &&
            isEntitled(r, now),
        );
        if (!open) continue;
        const claimedToday = ofKind
          .flatMap((r) => r.terms)
          .some(
            (t) =>
              t.lastClaimAt && riyadhDayKey(new Date(t.lastClaimAt)) === today,
          );
        if (claimedToday) continue;
        const term = open.terms.find(
          (t) =>
            !t.revokedAt &&
            termPaid(t) &&
            new Date(t.startAt) <= now &&
            now < new Date(t.endAt) &&
            claimableNow(t, now) > 0,
        );
        if (term) due.push({ kind, term });
      }
      if (!due.length) continue;
      const products = due.map((d) =>
        cfg.products.find((p) => p.kind === d.kind),
      );
      // BF15b · Copy B: 1+ earlier days banked (today's claim + at least one
      // more ready) → the days left in that term; the nearest end if both.
      const banked = due.filter((d) => claimableNow(d.term, now) >= 2);
      out.push({
        userId,
        rgDaily: products.reduce((s, p) => s + (p?.daily_rg ?? 0), 0),
        skuName: products
          .map((p, i) => p?.name.en ?? due[i].kind)
          .join(' and '),
        bankDays: banked.length
          ? Math.min(...banked.map((d) => termDaysLeft(d.term, now)))
          : null,
      });
    }
    return out;
  }

  /** NT-020: VIP members now (paid or in grace: perks stay, #19). */
  vipMembers(after: string | null, limit: number): Promise<string[]> {
    return this.repo.userPage(
      ['vip'],
      ENTITLED_STATES,
      this.clock.now(),
      after,
      limit,
    );
  }

  // ------------------------------------------------------------- status

  /** Sultan's VIP Circle active now (perks, VIP-only items, plate window, +10 %). */
  vipActive(userId: string): Promise<boolean> {
    return this.repo.hasEntitled(userId, 'vip', this.clock.now());
  }

  /**
   * BF53 · TC-387: VIP status for the Garage / Profile (VipStatusService):
   * a row past its expiry is re-read from the store first, so a renewal is
   * not taken for a lapse and a lapse is applied at once.
   */
  async vipActiveNow(userId: string): Promise<boolean> {
    await this.recheck(userId);
    return this.vipActive(userId);
  }

  /** Kinds the Captain holds now (paid or in grace). */
  async heldKinds(userId: string): Promise<Set<SubscriptionKind>> {
    const now = this.clock.now();
    const rows = await this.repo.findByUser(userId);
    return new Set(rows.filter((r) => isEntitled(r, now)).map((r) => r.kind));
  }

  // ----------------------------------------------------- STO-21 / STO-22

  /**
   * GET /iap/subscriptions: products, what the Captain holds, VIP's season
   * rewards. BF16 EX-013: `country` is the client's store country (the
   * Falcon Vault price test runs in EG + MA only); `expose` logs the
   * exposure (the Vaults page GET, not the verify reply; the LOB-06 card
   * exposes too).
   */
  async view(
    userId: string,
    opts: { country?: unknown; expose?: boolean } = {},
  ): Promise<{ data: SubscriptionsView }> {
    await this.recheck(userId);
    const now = this.clock.now();
    const [cfg, linked, rows, iapCfg, platesCfg, calendar, country] =
      await Promise.all([
        this.config.get('subscriptions'),
        this.accountLinked(userId),
        this.repo.findByUser(userId),
        this.config.get('iap'),
        this.config.get('plates'),
        this.config.get('season_calendar'),
        this.storeCountry(userId, opts.country),
      ]);
    const lang = getContextLang(userId) ?? Language.ENGLISH;
    const falcon = await this.falconArm(userId, cfg, {
      country,
      falconEver: rows.some((r) => r.kind === 'falcon'),
    });
    if (falcon && opts.expose) {
      await this.abHooks!.exposeFalconPrice(userId, falcon.variant);
    }
    const holdings = {} as SubscriptionsView['holdings'];
    for (const p of cfg.products) {
      holdings[p.kind] = this.holding(p.kind, rows, now);
    }
    const vip = holdings.vip;
    // STO-22 shows Season 1's car before Season 1 starts (display only)
    const sm = seasonShownOf(now, calendar.seasons);
    const season = sm
      ? cfg.member_rewards.find((r) => r.season === sm.season)
      : undefined;
    const memberCar = this.rewardView(season?.car_code ?? null);
    return {
      data: {
        store: 'google_play',
        accountLinked: linked,
        obfuscatedAccountId: linked
          ? obfuscatedAccountIdFor(
              (await this.users.getPlayerIdByUserId(userId)) ?? '',
            )
          : null,
        products: this.offered(cfg, falcon)
          .filter((p) => p.enabled)
          .map((p) => this.productView(p, lang)),
        holdings,
        vip: {
          active: !!vip?.active,
          renewsAt: vip?.renewsAt ?? null,
          endsAt: vip?.endsAt ?? null,
          season: sm?.season ?? null,
          memberCar,
          accessory: this.rewardView(season?.accessory_code ?? null),
          memberCarOwned: memberCar
            ? await this.ownsVipCar(userId, memberCar.assetId)
            : false,
          perks: {
            rgPackBonusPct: iapCfg.vip_bonus_pct,
            plateEarlyHours: platesCfg.crown.vip_window_hours,
            supportHours: VIP_SUPPORT_HOURS,
          },
        },
      },
    };
  }

  /**
   * POST /iap/google/subscription/verify: validate a Play subscription,
   * record its paid term(s) and grant them once. Safe to call again (the
   * client's retry / restore path on every launch).
   */
  async verifyGoogle(
    userId: string,
    dto: IapVerifyDto,
  ): Promise<{ data: SubscriptionsView }> {
    await this.withLock(
      `iap:sublock:google:${tokenHash(dto.purchaseToken)}`,
      () => this.verifyLocked(userId, dto),
    );
    return this.view(userId);
  }

  private async verifyLocked(userId: string, dto: IapVerifyDto) {
    const existing = await this.repo.findByToken(
      IapPlatform.GOOGLE,
      dto.purchaseToken,
    );
    if (existing && String(existing.userId) !== userId) {
      throw iapError(IapErrorCode.TOKEN_USED);
    }
    if (existing && existing.productId !== dto.productId) {
      throw iapError(IapErrorCode.TOKEN_USED);
    }
    if (!(await this.accountLinked(userId))) {
      throw iapError(IapErrorCode.GUEST_MUST_LINK);
    }
    const cfg = await this.config.get('subscriptions');
    // A product live ops has just hidden still records: the Captain paid.
    // BF16: an `alt_products` id (EX-013 B price) is that kind's product.
    const product = subscriptionProductById(cfg, dto.productId);
    if (!product) throw iapError(IapErrorCode.UNKNOWN_PRODUCT);

    const v = await this.validate(dto.purchaseToken);
    if (v.productId && v.productId !== dto.productId) {
      throw iapError(IapErrorCode.PURCHASE_INVALID);
    }
    if (v.state === 'pending') throw iapError(IapErrorCode.PURCHASE_PENDING);
    if (!existing && (!v.latestOrderId || v.state === 'expired')) {
      throw iapError(IapErrorCode.PURCHASE_INVALID);
    }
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
    if (v.obfuscatedAccountId) {
      const playerId = (await this.users.getPlayerIdByUserId(userId)) ?? '';
      if (v.obfuscatedAccountId !== obfuscatedAccountIdFor(playerId)) {
        throw iapError(IapErrorCode.ACCOUNT_MISMATCH);
      }
    }
    const countryMismatch = await this.checkStoreRegion(
      userId,
      cfg,
      dto.productId,
      v.regionCode,
    );
    const row = await this.sync(userId, product, dto.purchaseToken, v, cfg);
    await this.acknowledge(row, v);
    // Maulik §84: a new purchase by an EX-013-exposed Captain counts as an
    // EX-013 buyer; a mismatch flags the exposure (arm and purchase kept).
    if (!existing && this.abHooks) {
      await this.abHooks.noteFalconPurchase(userId, { countryMismatch });
    }
  }

  /**
   * BF16 (Maulik §83 #1, §84 #4): the purchase-time store country check.
   * The Captain's saved store country is compared with the `regionCode`
   * Play returns; an EX-013 B product (`alt_products`) is only for EG / MA.
   * A mismatch is logged (no personal data) and the purchase is kept (never
   * refuse or reverse money taken; Play Console availability is the hard
   * fence). Play is the authority: its region becomes the Captain's store
   * country (future eligibility). True on a mismatch (saved country set and
   * different). Never throws.
   */
  private async checkStoreRegion(
    userId: string,
    cfg: SubscriptionsConfig,
    productId: string,
    regionCode: string | null | undefined,
  ): Promise<boolean> {
    const region = countryCodeOf(regionCode);
    if (!region) return false;
    try {
      const alt = (cfg.alt_products ?? []).some(
        (a) => a.product_id === productId,
      );
      if (alt && !AB_EX013_GEOS.has(region)) {
        this.logger.warn(
          `EX-013 B product ${productId} bought outside EG/MA (store ${region})`,
        );
      }
      const u = await this.users.findLeanById(userId, { storeCountry: 1 });
      const saved = countryCodeOf(
        (u as { storeCountry?: unknown } | null)?.storeCountry,
      );
      const mismatch = !!saved && saved !== region;
      if (mismatch) {
        this.logger.warn(
          `Store country mismatch at purchase: saved ${saved}, Play ${region}`,
        );
      }
      if (saved !== region) await this.users.setStoreCountry(userId, region);
      return mismatch;
    } catch (err) {
      this.logger.warn(
        `Store country check skipped: ${(err as Error)?.message ?? err}`,
      );
      return false;
    }
  }

  // ---------------------------------------------------------------- sync

  /**
   * Writes the store state, opens a term per new paid order and grants what
   * the terms are owed (instant RG, member rewards, receipts). Detects a
   * lapse. Idempotent: the same store answer twice changes nothing.
   */
  async sync(
    userId: string,
    product: SubscriptionProductConfig,
    purchaseToken: string,
    v: ValidatedSubscription,
    cfg: SubscriptionsConfig,
  ): Promise<SubscriptionRow> {
    const now = this.clock.now();
    const previous = await this.repo.findByToken(
      IapPlatform.GOOGLE,
      purchaseToken,
    );
    // A refund ended the current term for good: the store's later answers
    // (often still "active" until the order is voided there) do not reopen it.
    const revokedCurrent =
      previous?.state === SubscriptionState.REVOKED &&
      (!v.latestOrderId || v.latestOrderId === previous.latestOrderId);
    const state = revokedCurrent
      ? SubscriptionState.REVOKED
      : (v.state as SubscriptionState);
    const expiresAt =
      revokedCurrent && previous ? previous.expiresAt : (v.expiresAt ?? now);
    // Lapse = the store moved an entitled row to a state without access
    // (judged on the stored state: the re-read usually comes after expiry).
    const wasEntitled = previous ? hadAccess(previous) : false;
    // BF15 · #19: coming back from account hold / pause / expiry, a paid
    // order restarts the term at its own period: hold days are a lapse and
    // never bank (only grace days do).
    const afterLapse = !!previous && LAPSED_STATES.includes(previous.state);
    const paidNow = PAID_STATES.includes(state);

    let row = await this.repo.upsertState({
      userId,
      platform: IapPlatform.GOOGLE,
      purchaseToken,
      productId: product.product_id,
      kind: product.kind,
      state,
      autoRenewing:
        state === SubscriptionState.REVOKED ? false : v.autoRenewing,
      startedAt: v.startTime ?? now,
      expiresAt,
      isTest: v.isTest,
      usd: product.usd,
      lastSyncedAt: now,
      ...(v.latestOrderId ? { latestOrderId: v.latestOrderId } : {}),
      ...(v.linkedPurchaseToken
        ? { linkedPurchaseToken: v.linkedPurchaseToken }
        : {}),
      ...(countryCodeOf(v.regionCode)
        ? { regionCode: countryCodeOf(v.regionCode)! }
        : {}),
    });
    const id = String(row._id);

    // BF70 · TC-110: the orders between the last one seen and this one, and
    // this one itself when the plan has ended since.
    const missed = await this.settleMissedOrders(row, product, v, now, {
      inclusive:
        !revokedCurrent && !paidNow && state !== SubscriptionState.GRACE,
    });
    row = missed.row;

    const known = v.latestOrderId
      ? row.terms.find((t) => t.orderId === v.latestOrderId)
      : undefined;
    // A new order = a new term (purchase or renewal). BF15 · #19: an order
    // seen first in grace is the renewal the store has not been paid for
    // (Play's latest order includes declined ones): its term opens unpaid,
    // banks its days and grants nothing until the payment goes through.
    if (
      !revokedCurrent &&
      v.latestOrderId &&
      (paidNow || state === SubscriptionState.GRACE) &&
      !known
    ) {
      const term = await this.newTerm(row, product, v, expiresAt, now, {
        paid: paidNow,
        afterLapse,
      });
      row = (await this.repo.addTerm(id, term)) ?? row;
      row = await this.clearLapseNotice(row, paidNow);
    } else if (!revokedCurrent && known && !known.revokedAt) {
      if (paidNow && !termPaid(known)) {
        // BF15 · #19: the store took the payment (grace or hold recovered):
        // the instant RG, the banked claims and the receipt follow below.
        await this.markPaid(row, known, product, expiresAt, now, afterLapse);
        row = await this.clearLapseNotice(row, true);
      } else if (paidNow && new Date(known.endAt) < expiresAt) {
        // Deferred / extended billing: the same paid order now ends later.
        await this.repo.setTermFields(id, known.orderId, { endAt: expiresAt });
      } else if (
        state === SubscriptionState.GRACE &&
        !termPaid(known) &&
        new Date(known.endAt) < expiresAt
      ) {
        // Grace extended by the store: the unpaid days keep banking.
        await this.repo.setTermFields(id, known.orderId, { endAt: expiresAt });
      } else if (
        !paidNow &&
        state !== SubscriptionState.GRACE &&
        !termPaid(known) &&
        !known.paymentFailedAt
      ) {
        // BF15 · #19: grace ended without the payment (account hold /
        // expiry): the order never pays out; hold = lapse (below).
        await this.repo.setTermFields(id, known.orderId, {
          paymentFailedAt: now,
        });
        this.logger.warn(
          `subscription renewal not paid sub=${id} order=${known.orderId} state=${state}`,
        );
      }
    }

    // Resubscribe: the replaced token stops counting (its banked days still pay).
    if (v.linkedPurchaseToken) {
      const old = await this.repo.findByToken(
        IapPlatform.GOOGLE,
        v.linkedPurchaseToken,
      );
      if (old && String(old.userId) === userId && !old.replacedByToken) {
        await this.repo.update(String(old._id), {
          replacedByToken: purchaseToken,
          ...(ENTITLED_STATES.includes(old.state)
            ? { state: SubscriptionState.EXPIRED }
            : {}),
        });
        // BF70 · TC-110: nothing re-reads it any more; the hourly job looks
        // once more for a last renewal the server missed.
        await this.repo.unset(String(old._id), ['ordersCheckedAt']);
      }
    }

    row = (await this.repo.findById(id)) ?? row;
    await this.settleTerms(row, product, cfg, now);
    if (missed.done && !row.ordersCheckedAt) {
      await this.repo.update(id, { ordersCheckedAt: now });
    } else if (!missed.done && row.ordersCheckedAt) {
      await this.repo.unset(id, ['ordersCheckedAt']);
    }
    if (wasEntitled && !hadAccess(row)) await this.onLapse(row, now);
    return (await this.repo.findById(id)) ?? row;
  }

  /**
   * BF70 · TC-110: the store names only its newest order, so a renewal taken
   * while the server was not told (no push, nobody playing) was never paid
   * out. Every earlier order without a paid term is asked for by its id; a
   * paid one opens its own term, and `settleTerms` then pays it like any
   * other: the instant RG once (ledger key per order), its claims, one
   * receipt, the VIP rewards. Orders never paid or refunded give nothing and
   * are not asked for again. Never throws. `done` is false while the store
   * has not answered for all of them (the hourly job asks again).
   */
  private async settleMissedOrders(
    row: SubscriptionRow,
    product: SubscriptionProductConfig,
    v: ValidatedSubscription,
    now: Date,
    opts: { inclusive: boolean },
  ): Promise<{ row: SubscriptionRow; done: boolean }> {
    const latest = v.latestOrderId;
    if (!latest) return { row, done: true };
    const id = String(row._id);
    const closed = new Set(row.closedOrders ?? []);
    const due = ordersUpTo(latest, opts.inclusive).filter((orderId) => {
      if (closed.has(orderId)) return false;
      const term = row.terms.find((t) => t.orderId === orderId);
      return !term || (!term.revokedAt && !termPaid(term));
    });
    let done = due.length <= MISSED_ORDERS_PER_RUN;
    for (const orderId of due.slice(0, MISSED_ORDERS_PER_RUN)) {
      let order: StoreOrder | null;
      try {
        order = await this.validator.subscriptionOrder(orderId);
      } catch (error) {
        this.logger.warn(
          `subscription order not checked sub=${id} order=${orderId}: ${String(error)}`,
        );
        return { row, done: false };
      }
      if (order?.state === 'pending') {
        done = false;
      } else if (order?.state === 'paid') {
        row = await this.openMissedTerm(row, product, v, orderId, order, now);
      } else if (orderId !== latest) {
        // The newest order is never closed: account hold can still recover it.
        await this.repo.closeOrder(id, orderId);
        const term = row.terms.find((t) => t.orderId === orderId);
        if (term && !term.paymentFailedAt) {
          await this.repo.setTermFields(id, orderId, { paymentFailedAt: now });
        }
        this.logger.log(
          `subscription order closed sub=${id} order=${orderId} state=${order?.state ?? 'unknown'}`,
        );
      }
    }
    return { row: (await this.repo.findById(id)) ?? row, done };
  }

  /** Opens (or marks paid) the term of a missed order, at its place among the terms. */
  private async openMissedTerm(
    row: SubscriptionRow,
    product: SubscriptionProductConfig,
    v: ValidatedSubscription,
    orderId: string,
    order: StoreOrder,
    now: Date,
  ): Promise<SubscriptionRow> {
    const id = String(row._id);
    const { n } = orderIndex(orderId);
    let { periodStart: startAt, periodEnd: endAt } = order;
    if (!startAt || !endAt) {
      // The store gave no period: count back from the newest order's end.
      endAt = v.expiresAt ?? now;
      for (let i = orderIndex(v.latestOrderId!).n; i > n; i--) {
        endAt = periodStartOf(product, endAt);
      }
      startAt = periodStartOf(product, endAt);
    }
    const calendar = await this.config.get('season_calendar');
    const sm = seasonMonthOf(startAt, calendar.seasons);
    const paid = {
      startAt,
      endAt,
      season: sm?.season,
      seasonMonth: sm?.month,
      lateAt: now,
    };
    this.logger.log(
      `subscription missed order settled sub=${id} order=${orderId}`,
    );
    if (row.terms.some((t) => t.orderId === orderId)) {
      await this.repo.setTermFields(id, orderId, {
        ...paid,
        awaitingPayment: false,
        paidAt: now,
      });
      return (await this.repo.findById(id)) ?? row;
    }
    const vip = product.kind === 'vip';
    const term: SubscriptionTerm = {
      orderId,
      ...paid,
      instantRg: vip ? 0 : product.instant_rg,
      dailyRg: vip ? 0 : product.daily_rg,
      claims: vip ? 0 : product.claims,
      claimed: 0,
      rewards: [],
    };
    const position = row.terms.filter(
      (t) => orderIndex(t.orderId).n < n,
    ).length;
    return (await this.repo.addTerm(id, term, position)) ?? row;
  }

  private async newTerm(
    row: SubscriptionRow,
    product: SubscriptionProductConfig,
    v: ValidatedSubscription,
    expiresAt: Date,
    now: Date,
    opts: { paid: boolean; afterLapse: boolean },
  ): Promise<SubscriptionTerm> {
    const lastEnd = row.terms.length
      ? Math.max(...row.terms.map((t) => new Date(t.endAt).getTime()))
      : 0;
    // The first order seen is a renewal (verify came after a renewal): its
    // term is the last period before the expiry, not the whole subscription.
    const renewal = /\.\.\d+$/.test(v.latestOrderId ?? '');
    const periodStart = periodStartOf(product, expiresAt);
    const first =
      renewal && !lastEnd && opts.paid
        ? periodStart.getTime()
        : (v.startTime ?? now).getTime();
    // A renewal starts where the previous paid term ended; never after its
    // own end. BF15: after a lapse (account hold, pause, expiry) it starts
    // at its own period instead (the lapse days never bank). BF70: so does
    // one after an order that has no term (refunded, or not checked yet).
    const gap =
      orderIndex(v.latestOrderId!).n -
        Math.max(...row.terms.map((t) => orderIndex(t.orderId).n)) >
      1;
    const from =
      lastEnd && (opts.afterLapse || gap)
        ? Math.max(lastEnd, periodStart.getTime())
        : lastEnd || first;
    const startAt = new Date(Math.min(expiresAt.getTime(), from));
    const calendar = await this.config.get('season_calendar');
    const sm = seasonMonthOf(startAt, calendar.seasons);
    return {
      orderId: v.latestOrderId!,
      startAt,
      endAt: expiresAt,
      instantRg: product.kind === 'vip' ? 0 : product.instant_rg,
      dailyRg: product.kind === 'vip' ? 0 : product.daily_rg,
      claims: product.kind === 'vip' ? 0 : product.claims,
      claimed: 0,
      season: sm?.season,
      seasonMonth: sm?.month,
      rewards: [],
      ...(opts.paid ? {} : { awaitingPayment: true }),
    };
  }

  /**
   * BF15 · #19: the store reports an order paid that was opened unpaid (in
   * grace). Grace recovered: the term keeps its start, so the grace days are
   * banked claims now. Account hold recovered (`afterLapse`): the failed
   * period never pays; the term restarts at the recovered period. The grants
   * then go through `settleTerms` with the same ledger keys as ever (instant
   * `sub:instant:google:<order>`, claims per range): paid exactly once.
   */
  private async markPaid(
    row: SubscriptionRow,
    term: SubscriptionTerm,
    product: SubscriptionProductConfig,
    expiresAt: Date,
    now: Date,
    afterLapse: boolean,
  ): Promise<void> {
    const fields: Partial<SubscriptionTerm> = {
      awaitingPayment: false,
      paidAt: now,
      endAt: new Date(
        Math.max(new Date(term.endAt).getTime(), expiresAt.getTime()),
      ),
    };
    if (afterLapse || term.paymentFailedAt) {
      const startAt = new Date(
        Math.min(
          expiresAt.getTime(),
          Math.max(
            new Date(term.startAt).getTime(),
            periodStartOf(product, expiresAt).getTime(),
          ),
        ),
      );
      const calendar = await this.config.get('season_calendar');
      const sm = seasonMonthOf(startAt, calendar.seasons);
      Object.assign(fields, {
        startAt,
        endAt: expiresAt,
        season: sm?.season,
        seasonMonth: sm?.month,
      });
    }
    await this.repo.setTermFields(String(row._id), term.orderId, fields);
    this.logger.log(
      `subscription renewal paid sub=${String(row._id)} order=${term.orderId}${afterLapse ? ' (after hold)' : ''}`,
    );
  }

  /** A paid term ends the lapse: the next lapse gets its own NT-005 notice. */
  private async clearLapseNotice(
    row: SubscriptionRow,
    paid: boolean,
  ): Promise<SubscriptionRow> {
    if (!paid || !row.lapseNoticeAt) return row;
    await this.repo.unset(String(row._id), ['lapseNoticeAt']);
    return { ...row, lapseNoticeAt: undefined };
  }

  /**
   * Grants each paid term once: vault instant RG, receipts; then the VIP
   * member rewards owed now. BF15 · #19: a term the store has not been paid
   * for (grace) grants nothing, not even its receipt, until it is paid.
   */
  private async settleTerms(
    row: SubscriptionRow,
    product: SubscriptionProductConfig,
    cfg: SubscriptionsConfig,
    now: Date,
  ): Promise<void> {
    const userId = String(row.userId);
    for (const [i, term] of row.terms.entries()) {
      if (term.revokedAt || !termPaid(term)) continue;
      if (term.instantRg > 0 && !term.instantTxnId) {
        await this.grantInstant(row, term);
      }
      if (!term.receiptAt) await this.writeReceipt(row, product, term, i);
    }
    // BF70 · TC-110: a missed VIP month still owes its rewards after the end.
    const late = row.terms.some((t) => t.lateAt && !t.revokedAt);
    if (row.kind === 'vip' && (isEntitled(row, now) || late)) {
      const calendar = await this.config.get('season_calendar');
      await this.rewards
        .grantDue(
          row,
          cfg,
          now,
          seasonMonthOf(now, calendar.seasons),
          calendar.seasons,
        )
        .catch((e: unknown) =>
          this.logger.error(
            `member reward grant failed user=${userId} sub=${String(row._id)}: ${String(e)}`,
          ),
        );
    }
  }

  private async grantInstant(row: SubscriptionRow, term: SubscriptionTerm) {
    const userId = String(row.userId);
    const res = await this.wallet.grant({
      userId,
      asset: LedgerAsset.RG,
      amount: term.instantRg,
      source: WalletSource.VAULT,
      idempotencyKey: `sub:instant:google:${term.orderId}`,
      referenceType: 'subscription',
      referenceId: String(row._id),
      meta: { kind: row.kind, orderId: term.orderId, instant: true },
    });
    await this.repo.setTermFields(String(row._id), term.orderId, {
      instantTxnId: res.transactionId ?? 'replay',
    });
    if (!res.idempotentReplay && res.granted > 0) {
      const balance = (await this.wallet.getBalances(userId)).data.totalRg;
      this.analytics.emit({
        name: 'currency_earn',
        userId,
        params: {
          currency: 'rg',
          source: 'other',
          amount: res.granted,
          balance_after: balance,
          mode: '',
          ref_id: term.orderId,
        },
      });
    }
  }

  /** NT-030 (first term) / NT-005 renewal receipt (later terms); Inbox kept for life. */
  private async writeReceipt(
    row: SubscriptionRow,
    product: SubscriptionProductConfig,
    term: SubscriptionTerm,
    index: number,
  ) {
    const userId = String(row.userId);
    const name = product.name.en;
    const price = await this.priceText(term.orderId);
    try {
      if (index === 0) {
        await this.inbox.write({
          userId,
          type: InboxMessageType.RECEIPT,
          sourceRef: `sub:${term.orderId}`,
          template: 'subscription',
          vars: {
            item_name: name,
            receipt_no: term.orderId,
            price,
            store: STORE_NAME[row.platform],
            date: term.startAt.toISOString(),
            rg_amount: term.instantRg ? rgText(term.instantRg) : null,
          },
        });
      } else {
        const ref = `sub:${term.orderId}`;
        const vars = {
          sku_name: name,
          term: product.period === 'week' ? '1 week' : '1 month',
          receipt_no: term.orderId,
        };
        await this.inbox.write({
          userId,
          type: InboxMessageType.SUBSCRIPTION_RENEWAL,
          sourceRef: ref,
          template: row.kind === 'vip' ? 'vip' : 'vault',
          // BF70 · TC-896: the LOB-08d rows. No per-day price: the board
          // draws one, but Subscriptions #12 never shows it.
          vars: {
            ...vars,
            price,
            kind: row.kind,
            plan: planText(product, price),
            next_renewal: riyadhDateText(new Date(term.endAt)),
            ...(row.kind === 'vip'
              ? {}
              : {
                  granted_rg: String(term.instantRg),
                  daily_claim: `${term.dailyRg} a day for ${term.claims} days`,
                }),
          },
        });
        await this.notif
          .push({
            userId,
            nt: 'NT-005',
            variant: 'A',
            triggerRef: ref,
            vars,
            ...vipLink(row.kind),
          })
          .catch((e: unknown) =>
            this.logger.warn(`NT-005 push not sent: ${String(e)}`),
          );
      }
      await this.repo.setTermFields(String(row._id), term.orderId, {
        receiptAt: this.clock.now(),
      });
    } catch (e) {
      this.logger.warn(
        `subscription receipt not written order=${term.orderId}: ${String(e)}`,
      );
    }
  }

  /** Lapse: NT-005 lapse notice once; VIP frame / title revert (Garage #8). */
  private async onLapse(row: SubscriptionRow, now: Date) {
    const userId = String(row.userId);
    if (row.kind === 'vip' && !(await this.vipActive(userId))) {
      const doc = await this.inventory.findByUserIdMongoDoc(userId);
      if (doc) {
        await this.garage
          .revertVipLapse(userId, doc)
          .then((changed) =>
            changed ? this.inventory.refreshCaches(userId) : undefined,
          )
          .catch((e: unknown) =>
            this.logger.warn(`VIP lapse revert failed: ${String(e)}`),
          );
      }
    }
    if (row.lapseNoticeAt) return;
    const cfg = await this.config.get('subscriptions');
    const product = cfg.products.find((p) => p.kind === row.kind);
    const name = product?.name.en ?? row.productId;
    const ref = `sub-lapse:${String(row._id)}:${row.latestOrderId ?? ''}`;
    // BF53 · TC-896: a date for players ("10 Dec 2026", server clock), not ISO.
    const vars = {
      sku_name: name,
      end_date: riyadhDateText(
        new Date(Math.min(new Date(row.expiresAt).getTime(), now.getTime())),
      ),
      lapse_effect: LAPSE_EFFECT[row.kind],
    };
    // BF53 · TC-896: the LOB-08e detail (board Inbox-Master "lapse"): Plan
    // row, Kept forever / Greyed out / Stopped boxes (Subscriptions #13–15,
    // #18) and the kind for the CTA (VIP Circle or Vaults).
    const lastOrder = [...row.terms].reverse().find((t) => !t.revokedAt);
    const price = lastOrder ? await this.priceText(lastOrder.orderId) : null;
    const detail = {
      kind: row.kind,
      plan: product ? planText(product, price) : name,
      ...LAPSE_BOXES[row.kind],
    };
    await this.inbox
      .write({
        userId,
        type: InboxMessageType.SUBSCRIPTION_LAPSE,
        sourceRef: ref,
        vars: { ...vars, ...detail },
      })
      .catch((e: unknown) =>
        this.logger.warn(`NT-005 lapse inbox not written: ${String(e)}`),
      );
    await this.notif
      .push({
        userId,
        nt: 'NT-005',
        variant: 'B',
        triggerRef: ref,
        vars,
        ...vipLink(row.kind),
      })
      .catch((e: unknown) =>
        this.logger.warn(`NT-005 lapse push not sent: ${String(e)}`),
      );
    await this.repo.update(String(row._id), { lapseNoticeAt: now });
  }

  private async acknowledge(row: SubscriptionRow, v: ValidatedSubscription) {
    if (v.acknowledged || row.acknowledgedAt || !v.latestOrderId) return;
    try {
      await this.validator.acknowledgeSubscription(
        row.productId,
        row.purchaseToken,
      );
      await this.repo.update(String(row._id), {
        acknowledgedAt: this.clock.now(),
      });
    } catch (error) {
      // Retried on the next verify / RTDN / resync; Play allows 3 days.
      this.logger.warn(
        `subscription acknowledge failed sub=${String(row._id)}: ${String(error)}`,
      );
    }
  }

  // ------------------------------------------------------ RTDN + resync

  /** RTDN `subscriptionNotification`: re-read a known token (unknown: the client's verify records it). */
  async onStoreNotification(purchaseToken: string): Promise<void> {
    const row = await this.repo.findByToken(IapPlatform.GOOGLE, purchaseToken);
    if (!row) {
      this.logger.log(
        'rtdn: subscription token not seen yet (client verify records it)',
      );
      return;
    }
    await this.withLock(`iap:sublock:google:${tokenHash(purchaseToken)}`, () =>
      this.refresh(row),
    );
  }

  /**
   * BF53 · TC-378 / 379 / 380 (Subscriptions #5, #19, #20): the Captain's
   * own reads re-read the rows the store may have moved on (`recheckDue`):
   * a renewal (new term, instant RG, NT-005 receipt), a grace period (amber
   * Fix payment state) or a fixed payment (the renewal paid) shows on the
   * next Store / Lobby visit, not only after the RTDN push or the hourly
   * resync. Never throws; a row another request is re-reading is skipped.
   * Waits at most RECHECK_BUDGET_MS.
   */
  async recheck(userId: string): Promise<void> {
    let run = this.rechecks.get(userId);
    if (!run) {
      run = this.recheckNow(userId)
        .catch((e: unknown) =>
          this.logger.warn(`subscription re-check failed: ${String(e)}`),
        )
        .finally(() => this.rechecks.delete(userId));
      this.rechecks.set(userId, run);
    }
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      run,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, RECHECK_BUDGET_MS);
        timer.unref?.();
      }),
    ]);
    if (timer) clearTimeout(timer);
  }

  private async recheckNow(userId: string): Promise<void> {
    const now = this.clock.now();
    const due = (await this.repo.findByUser(userId)).filter((r) =>
      recheckDue(r, now),
    );
    for (const row of due) {
      const key = `iap:sublock:google:${tokenHash(row.purchaseToken)}`;
      const token = randomUUID();
      if (!(await this.redis.tryLock(key, token, LOCK_TTL_MS))) continue;
      try {
        await this.refresh(row);
      } catch (error) {
        this.logger.warn(
          `subscription re-check failed sub=${String(row._id)}: ${String(error)}`,
        );
      } finally {
        await this.redis.unlock(key, token).catch(() => false);
      }
    }
  }

  /** Hourly: entitled rows past their expiry (renewal or lapse without a push), grace / hold rows. */
  async resyncStale(): Promise<number> {
    const now = this.clock.now();
    const stale = await this.repo.findStale(
      now,
      new Date(now.getTime() - RESYNC_STALE_MS),
      RESYNC_BATCH,
    );
    return this.resyncRows(stale);
  }

  /**
   * BF70 · TC-110, hourly: subscriptions whose missed orders are not settled
   * yet, running or ended in the last 60 days. Each is re-read once; `sync`
   * pays what was missed and marks the row, so later runs find it no more.
   */
  async settleUncheckedOrders(): Promise<number> {
    return this.resyncRows(
      await this.repo.findOrdersUnchecked(
        new Date(this.clock.now().getTime() - MISSED_ORDERS_MS),
        RESYNC_BATCH,
      ),
    );
  }

  private async resyncRows(rows: readonly SubscriptionRow[]): Promise<number> {
    let synced = 0;
    for (const row of rows) {
      try {
        await this.withLock(
          `iap:sublock:google:${tokenHash(row.purchaseToken)}`,
          () => this.refresh(row),
        );
        synced++;
      } catch (error) {
        this.logger.warn(
          `subscription resync failed sub=${String(row._id)}: ${String(error)}`,
        );
      }
    }
    return synced;
  }

  /**
   * BF15 · Subscriptions #17, daily: on the season's first day every active
   * VIP gets the season's member car (once per season; Captains who join
   * later in month 1 get it at purchase, in `sync`). The other days of month
   * 1 it catches up a failed grant or a renewal paid after grace; it also
   * catches up the month-2 accessory and a reward configured late.
   */
  async grantDueRewards(): Promise<number> {
    const now = this.clock.now();
    const [cfg, calendar] = await Promise.all([
      this.config.get('subscriptions'),
      this.config.get('season_calendar'),
    ]);
    const sm = seasonMonthOf(now, calendar.seasons);
    let done = 0;
    let after: string | undefined;
    for (;;) {
      const rows = await this.repo.findEntitledVip(now, 200, after);
      if (!rows.length) break;
      for (const row of rows) {
        after = String(row._id);
        if (
          await this.rewards.grantDue(row, cfg, now, sm).catch((e: unknown) => {
            this.logger.error(
              `member reward job failed sub=${String(row._id)}: ${String(e)}`,
            );
            return false;
          })
        ) {
          done++;
        }
      }
      if (rows.length < 200) break;
    }
    return done;
  }

  /** Re-reads one token from the store and applies it. */
  private async refresh(row: SubscriptionRow): Promise<void> {
    const cfg = await this.config.get('subscriptions');
    const product =
      subscriptionProductById(cfg, row.productId) ??
      cfg.products.find((p) => p.kind === row.kind);
    if (!product) {
      this.logger.error(`subscription product missing sub=${String(row._id)}`);
      return;
    }
    let v: ValidatedSubscription;
    try {
      v = await this.validator.validateSubscription(row.purchaseToken);
    } catch (error) {
      // Play forgets tokens ~60 days after expiry: treat as lapsed.
      if (
        error instanceof ReceiptValidatorError &&
        error.reason === 'invalid_token'
      ) {
        const now = this.clock.now();
        const was = hadAccess(row);
        const updated = await this.repo.update(String(row._id), {
          state:
            row.state === SubscriptionState.REVOKED
              ? SubscriptionState.REVOKED
              : SubscriptionState.EXPIRED,
          lastSyncedAt: now,
          // BF70: the store has nothing more to say about its orders
          ordersCheckedAt: now,
        });
        if (was && updated) await this.onLapse(updated, now);
        return;
      }
      throw error;
    }
    const synced = await this.sync(
      String(row.userId),
      product,
      row.purchaseToken,
      v,
      cfg,
    );
    await this.acknowledge(synced, v);
  }

  // ------------------------------------------------------------- refunds

  /** Refunded / charged-back subscription orders (RTDN voided push or the daily voided list). */
  async voidOrders(voided: readonly VoidedPurchase[]): Promise<number> {
    let done = 0;
    for (const v of voided) {
      if (v.kind !== 'subscription') continue;
      const row =
        (v.orderId ? await this.repo.findByOrderId(v.orderId) : null) ??
        (await this.repo.findByToken(IapPlatform.GOOGLE, v.purchaseToken));
      if (!row) continue;
      // BF70 · TC-110: a refunded order without a term granted nothing; it
      // must not take back another term.
      const orderId = v.orderId ?? row.terms.at(-1)?.orderId;
      if (!orderId || !row.terms.some((t) => t.orderId === orderId)) continue;
      const changed = await this.withLock(
        `iap:sublock:google:${tokenHash(row.purchaseToken)}`,
        () => this.revokeTerm(String(row._id), orderId),
      );
      if (changed) done++;
    }
    return done;
  }

  /**
   * Subscriptions #16 (user 2026-11-25): a refunded term takes back what it
   * granted. Vault: the instant + claimed RG (the balance may go below 0,
   * like RG packs; unclaimed days drop) + the NT-039 note. VIP: that term's
   * member car + kit and accessory. When it is the current term, the perks
   * end now. Idempotent per order.
   */
  private async revokeTerm(subId: string, orderId: string): Promise<boolean> {
    const row = await this.repo.findById(subId);
    const term = row?.terms.find((t) => t.orderId === orderId);
    if (!row || !term || term.revokedAt) return false;
    const now = this.clock.now();
    const userId = String(row.userId);
    const wasEntitled = hadAccess(row);

    let clawbackRg = 0;
    let balanceAfter: number | null = null;
    if (row.kind !== 'vip') {
      clawbackRg =
        (term.instantTxnId ? term.instantRg : 0) + term.claimed * term.dailyRg;
      const debit = {
        userId,
        currency: WalletCurrency.RG,
        amount: clawbackRg,
        // The ledger's only negative-allowed debit is the purchase refund.
        source: WalletSource.IAP,
        referenceType: 'iap_refund',
        referenceId: subId,
        idempotencyKey: `sub:void:google:${orderId}`,
        meta: { kind: row.kind, orderId, subscription: true },
      };
      // The debit is idempotent by key: a crash before the mark is finished
      // by the next voided run (same key → replay, then the mark).
      if (clawbackRg > 0 && isMongoTransactionsEnabled()) {
        balanceAfter = await runInMongoTransaction(
          this.connection,
          async (s) => (await this.wallet.clawbackRg(debit, s)).balanceAfter,
        );
        await this.wallet.afterGrantCommit(userId, [LedgerAsset.RG]);
      } else if (clawbackRg > 0) {
        balanceAfter = (await this.wallet.clawbackRg(debit)).balanceAfter;
      }
      await this.repo.setTermFields(subId, orderId, {
        revokedAt: now,
        clawbackRg,
      });
    } else {
      await this.rewards.revokeTerm(row, term, now);
      await this.repo.setTermFields(subId, orderId, { revokedAt: now });
      // BF15 · NT-039 VIP refund variant (Notifications Copy), instead of
      // variant A: "{store} refunded your VIP membership. This term's VIP
      // perks and member items have been removed." CTA "View VIP".
      await this.inbox
        .write({
          userId,
          type: InboxMessageType.REFUND,
          sourceRef: `sub:${orderId}`,
          template: 'vip',
          vars: { store: STORE_NAME[row.platform], order_id: orderId },
          deeplink: VIP_REFUND_DEEPLINK,
        })
        .catch((e: unknown) =>
          this.logger.warn(`VIP refund inbox not written: ${String(e)}`),
        );
    }
    this.logger.warn(
      `subscription term refunded sub=${subId} order=${orderId} kind=${row.kind} clawback=${clawbackRg}`,
    );

    const latest = row.terms.at(-1)?.orderId === orderId;
    if (latest) {
      await this.repo.update(subId, {
        state: SubscriptionState.REVOKED,
        autoRenewing: false,
        expiresAt: new Date(
          Math.min(new Date(row.expiresAt).getTime(), now.getTime()),
        ),
      });
    }

    if (row.kind !== 'vip') {
      const cfg = await this.config.get('subscriptions');
      const name =
        cfg.products.find((p) => p.kind === row.kind)?.name.en ?? row.productId;
      balanceAfter ??= (await this.wallet.getBalances(userId)).data.totalRg;
      await this.inbox
        .write({
          userId,
          type: InboxMessageType.REFUND,
          sourceRef: `sub:${orderId}`,
          template: balanceAfter < 0 ? 'rg_pack_negative' : 'rg_pack',
          vars: {
            store: STORE_NAME[row.platform],
            pack_name: name,
            rg_amount: rgText(clawbackRg),
            balance_rg: rgText(balanceAfter),
            order_id: orderId,
          },
        })
        .catch((e: unknown) =>
          this.logger.warn(
            `subscription refund inbox not written: ${String(e)}`,
          ),
        );
      if (clawbackRg > 0) {
        this.analytics.emit({
          name: 'currency_spend',
          userId,
          params: {
            currency: 'RG',
            sink: 'other',
            item_id: row.productId,
            rarity: '',
            amount: clawbackRg,
            balance_after: balanceAfter,
            deal_id: '',
            instrument: '',
            discount_pct: 0,
          },
        });
      }
    }
    const fresh = await this.repo.findById(subId);
    if (fresh && wasEntitled && !hadAccess(fresh)) {
      await this.onLapse(fresh, now);
    }
    return true;
  }

  // ------------------------------------------------------------ LOB-05

  /** GET /iap/vaults: each vault the Captain holds or has banked claims in. */
  async vaults(userId: string): Promise<{ data: { vaults: VaultView[] } }> {
    await this.recheck(userId);
    const now = this.clock.now();
    const [cfg, rows] = await Promise.all([
      this.config.get('subscriptions'),
      this.repo.findByUser(userId, VAULT_KINDS),
    ]);
    return { data: { vaults: this.vaultViews(cfg, rows, now) } };
  }

  /** POST /iap/vaults/claim: every claim ready (banked days included) in one lump, per vault. */
  async claim(
    userId: string,
    kind?: SubscriptionKind,
  ): Promise<{ data: VaultClaimView }> {
    // BF53: a renewal the store took since the last read claims with it.
    await this.recheck(userId);
    return {
      data: await this.withLock(`iap:vault:${userId}`, () =>
        this.claimLocked(userId, kind),
      ),
    };
  }

  private async claimLocked(
    userId: string,
    kind?: SubscriptionKind,
  ): Promise<VaultClaimView> {
    const now = this.clock.now();
    const rows = await this.repo.findByUser(
      userId,
      kind ? [kind] : VAULT_KINDS,
    );
    const claimed = new Map<SubscriptionKind, { claims: number; rg: number }>();
    for (const row of rows) {
      if (row.kind === 'vip') continue;
      for (const term of row.terms) {
        const n = claimableNow(term, now);
        if (n <= 0 || term.dailyRg <= 0) continue;
        const from = term.claimed;
        const to = from + n;
        const rg = n * term.dailyRg;
        const credit = (s?: ClientSession) =>
          this.wallet.grant(
            {
              userId,
              asset: LedgerAsset.RG,
              amount: rg,
              source: WalletSource.VAULT,
              // Same range → same key: a retry after a crash never pays twice.
              idempotencyKey: `sub:claim:google:${term.orderId}:${from}-${to}`,
              referenceType: 'subscription_claim',
              referenceId: String(row._id),
              meta: { kind: row.kind, orderId: term.orderId, claims: n },
            },
            s,
          );
        const advance = (s?: ClientSession) =>
          this.repo.advanceClaimed(
            String(row._id),
            term.orderId,
            from,
            to,
            now,
            s,
          );
        let res: Awaited<ReturnType<typeof credit>> | null = null;
        if (isMongoTransactionsEnabled()) {
          // Credit + claim count in one transaction; a raced claim rolls back.
          res = await runInMongoTransaction(this.connection, async (s) => {
            const r = await credit(s);
            if (!(await advance(s))) throw new VaultClaimRaced();
            return r;
          }).catch((e: unknown) => {
            if (e instanceof VaultClaimRaced) return null;
            throw e;
          });
          if (!res) continue;
          await this.wallet.afterGrantCommit(userId, [LedgerAsset.RG]);
        } else {
          // No replica set (local only): the ledger key makes the credit
          // idempotent; a lost race replays the same key.
          res = await credit();
          if (!(await advance())) continue;
        }
        const sum = claimed.get(row.kind) ?? { claims: 0, rg: 0 };
        claimed.set(row.kind, { claims: sum.claims + n, rg: sum.rg + rg });
        if (res && !res.idempotentReplay) {
          const balance = (await this.wallet.getBalances(userId)).data.totalRg;
          this.analytics.emit({
            name: 'currency_earn',
            userId,
            params: {
              currency: 'rg',
              source: 'vault_claim',
              amount: rg,
              balance_after: balance,
              mode: '',
              ref_id: term.orderId,
            },
          });
        }
      }
    }
    if (!claimed.size) throw iapError(IapErrorCode.NOTHING_TO_CLAIM);
    const [cfg, balances, fresh] = await Promise.all([
      this.config.get('subscriptions'),
      this.wallet.getBalances(userId),
      this.repo.findByUser(userId, VAULT_KINDS),
    ]);
    const list = [...claimed.entries()].map(([k, sum]) => ({
      kind: k,
      ...sum,
    }));
    return {
      claimed: list,
      totalRg: list.reduce((s, c) => s + c.rg, 0),
      balances: { rc: balances.data.totalRc, rg: balances.data.totalRg },
      vaults: this.vaultViews(cfg, fresh, now),
    };
  }

  // ------------------------------------------------------------ LOB-06

  /**
   * GET /iap/subscription-card: the lobby offer card after a win (or none).
   * BF16 EX-013: the Falcon Vault is offered at the Captain's arm; a card
   * that shows a Falcon Vault price exposes (first render on any surface,
   * Ashish 2026-11-27).
   */
  async offerCard(
    userId: string,
    opts: { country?: unknown } = {},
  ): Promise<{ data: SubscriptionCardView }> {
    const now = this.clock.now();
    const [cfg, rows, card, user] = await Promise.all([
      this.config.get('subscriptions'),
      this.repo.findByUser(userId),
      this.cards.find(userId),
      this.users.findByIdFullDoc(userId, false, undefined, {
        completedMatches: 1,
        lastMatch: 1,
        storeCountry: 1,
      }),
    ]);
    const held = new Set(
      rows.filter((r) => isEntitled(r, now)).map((r) => r.kind),
    );
    const u = user as unknown as {
      completedMatches?: number;
      lastMatch?: { matchId: string; outcome: string | null } | null;
      storeCountry?: string | null;
    };
    const d = offerCardDecision({
      completedMatches: u?.completedMatches ?? 0,
      last: u?.lastMatch ?? null,
      card: card
        ? {
            shownAt: card.shownAt,
            shownForMatchId: card.shownForMatchId,
            lastKind: card.lastKind,
            dismissedUntil: card.dismissedUntil,
          }
        : null,
      held: {
        vaults: held.has('falcon') || held.has('royal'),
        vip: held.has('vip'),
      },
      now,
      rules: cfg.offer_card,
    });
    if (!d.show) return { data: { show: false, kind: null, products: [] } };
    if (d.markShown) {
      await this.cards.upsert(userId, {
        shownAt: now,
        shownForMatchId: u.lastMatch!.matchId,
        lastKind: d.kind,
      });
    }
    const lang = getContextLang(userId) ?? Language.ENGLISH;
    const falcon =
      d.kind === 'vip'
        ? null
        : await this.falconArm(userId, cfg, {
            country: await this.storeCountry(
              userId,
              opts.country,
              u?.storeCountry,
            ),
            falconEver: rows.some((r) => r.kind === 'falcon'),
          });
    const products = this.offered(cfg, falcon).filter(
      (p) =>
        p.enabled && (d.kind === 'vip' ? p.kind === 'vip' : p.kind !== 'vip'),
    );
    if (falcon && products.some((p) => p.kind === 'falcon')) {
      await this.abHooks!.exposeFalconPrice(userId, falcon.variant);
    }
    return {
      data: {
        show: true,
        kind: d.kind,
        products: products.map((p) => this.productView(p, lang)),
      },
    };
  }

  /** POST /iap/subscription-card/dismiss: N days of quiet (Onboarding #5). */
  async dismissCard(
    userId: string,
  ): Promise<{ data: { dismissedUntil: string } }> {
    const cfg = await this.config.get('subscriptions');
    const until = new Date(
      this.clock.now().getTime() +
        cfg.offer_card.dismiss_days * 24 * 60 * 60 * 1000,
    );
    await this.cards.upsert(userId, { dismissedUntil: until });
    return { data: { dismissedUntil: until.toISOString() } };
  }

  // ------------------------------------------------------------- helpers

  /**
   * BF16 (Maulik §83 #1): the Captain's Play store country. A valid `sent`
   * (Play Billing `BillingConfig.countryCode`) is saved on the Captain
   * (`storeCountry`) and used; else the saved one. `saved` skips the read
   * when the caller already has it. A read or write failure falls back to
   * `sent` (no country = control for EX-013).
   */
  private async storeCountry(
    userId: string,
    sent: unknown,
    saved?: unknown,
  ): Promise<string | null> {
    const code = countryCodeOf(sent);
    try {
      if (code) {
        if (code !== saved) await this.users.setStoreCountry(userId, code);
        return code;
      }
      if (saved !== undefined) return countryCodeOf(saved);
      const u = await this.users.findLeanById(userId, { storeCountry: 1 });
      return countryCodeOf(
        (u as { storeCountry?: unknown } | null)?.storeCountry,
      );
    } catch (err) {
      this.logger.warn(
        `Store country read/write failed: ${(err as Error)?.message ?? err}`,
      );
      return code;
    }
  }

  /** BF16 EX-013: the Captain's Falcon Vault product arm (null = live product). */
  private async falconArm(
    userId: string,
    cfg: SubscriptionsConfig,
    input: { country: unknown; falconEver: boolean },
  ): Promise<AbArm<string> | null> {
    if (!this.abHooks) return null;
    return this.abHooks.falconProduct(userId, { ...input, cfg });
  }

  /** The products offered: the Falcon Vault as the Captain's EX-013 product. */
  private offered(
    cfg: SubscriptionsConfig,
    falcon: AbArm<string> | null,
  ): SubscriptionProductConfig[] {
    const alt = falcon && subscriptionProductById(cfg, falcon.value);
    if (!alt || alt.kind !== 'falcon') return cfg.products;
    return cfg.products.map((p) =>
      p.kind === 'falcon' ? { ...alt, enabled: p.enabled } : p,
    );
  }

  private productView(
    p: SubscriptionProductConfig,
    lang: Language,
  ): SubscriptionProductView {
    return {
      kind: p.kind,
      productId: p.product_id,
      name: pickText(p.name, lang),
      period: p.period,
      instantRg: p.instant_rg,
      dailyRg: p.daily_rg,
      claims: p.claims,
      totalRg: p.instant_rg + p.daily_rg * p.claims,
    };
  }

  /** The newest row of a kind (the one that counts) as the client shows it. */
  private holding(
    kind: SubscriptionKind,
    rows: SubscriptionRow[],
    now: Date,
  ): SubscriptionHoldingView | null {
    const mine = rows.filter((r) => r.kind === kind);
    if (!mine.length) return null;
    const current =
      mine.find((r) => isEntitled(r, now)) ??
      mine.find((r) => !r.replacedByToken) ??
      mine[0];
    const active = isEntitled(current, now);
    const term = [...current.terms].reverse().find((t) => !t.revokedAt);
    return {
      kind,
      productId: current.productId,
      state: current.state,
      active,
      autoRenewing: current.autoRenewing,
      renewsAt:
        active && current.autoRenewing
          ? new Date(current.expiresAt).toISOString()
          : null,
      endsAt: new Date(current.expiresAt).toISOString(),
      claimed: term?.claimed ?? 0,
      claims: term?.claims ?? 0,
      claimable: mine.reduce(
        (s, r) => s + r.terms.reduce((x, t) => x + claimableNow(t, now), 0),
        0,
      ),
    };
  }

  private vaultViews(
    cfg: SubscriptionsConfig,
    rows: SubscriptionRow[],
    now: Date,
  ): VaultView[] {
    const today = riyadhDayKey(now);
    const out: VaultView[] = [];
    for (const kind of VAULT_KINDS) {
      const h = this.holding(kind, rows, now);
      if (!h || (!h.active && h.claimable <= 0)) continue;
      const mine = rows.filter((r) => r.kind === kind);
      const product = cfg.products.find((p) => p.kind === kind);
      const terms = mine.flatMap((r) => r.terms);
      const ready = terms.reduce((s, t) => s + claimableNow(t, now), 0);
      const readyRg = terms.reduce(
        (s, t) => s + claimableNow(t, now) * t.dailyRg,
        0,
      );
      const current = [...terms]
        .filter((t) => !t.revokedAt)
        .sort((a, b) => +new Date(b.startAt) - +new Date(a.startAt))[0];
      const next = h.active && current ? nextClaimAt(current, now) : null;
      const paymentPending = h.active && h.state === SubscriptionState.GRACE;
      // BF15b · #20: the claims saved in grace. When Play shows no new order
      // yet (its latest successful order is the last paid one), the renewal
      // the store is retrying starts where the last paid term ended: count
      // its days the way the paid renewal will (`newTerm`).
      const pendingTerm =
        paymentPending && product ? graceTerm(mine, terms, product, now) : null;
      const pendingClaims = pendingTerm
        ? claimsBanked(pendingTerm, now)
        : terms.reduce((s, t) => s + claimsBanked(t, now), 0);
      const dailyRg = current?.dailyRg ?? product?.daily_rg ?? 0;
      out.push({
        kind,
        productId: h.productId,
        name: product?.name.en ?? h.productId,
        active: h.active,
        paymentPending,
        pendingClaims,
        pendingRg: pendingClaims * (pendingTerm?.dailyRg ?? dailyRg),
        dailyRg,
        readyClaims: ready,
        readyRg,
        claimed: pendingTerm ? pendingTerm.claimed : h.claimed,
        claims: pendingTerm ? pendingTerm.claims : h.claims,
        claimedToday: terms.some(
          (t) =>
            t.lastClaimAt && riyadhDayKey(new Date(t.lastClaimAt)) === today,
        ),
        nextClaimAt: next ? next.toISOString() : null,
        renewsAt: h.renewsAt,
        endsAt: h.endsAt,
      });
    }
    return out;
  }

  private rewardView(code: string | null): MemberRewardView | null {
    const item = code ? CATALOG_BY_CODE.get(code) : null;
    if (!item?.type || item.assetId === null) return null;
    const model = item.modelCode ? CATALOG_BY_CODE.get(item.modelCode) : null;
    return {
      code: item.code,
      name: item.name ?? item.code,
      rarity: item.rarity ?? '',
      assetId: item.assetId,
      assetType: item.type,
      modelAssetId: model?.assetId ?? null,
      kitCount: item.kit?.length ?? 0,
    };
  }

  private async ownsVipCar(userId: string, assetId: number): Promise<boolean> {
    const doc = (await this.inventory.ownedSnapshot(userId, null)) as {
      ownCarSkins?: { assetId: number; source?: string }[];
    } | null;
    return (doc?.ownCarSkins ?? []).some(
      (s) => s.assetId === assetId && s.source === VIP_SOURCE,
    );
  }

  private async validate(
    purchaseToken: string,
  ): Promise<ValidatedSubscription> {
    try {
      return await this.validator.validateSubscription(purchaseToken);
    } catch (error) {
      if (error instanceof ReceiptValidatorError) {
        if (error.reason === 'not_configured') {
          throw iapError(IapErrorCode.IAP_NOT_CONFIGURED);
        }
        if (error.reason === 'invalid_token') {
          throw iapError(IapErrorCode.PURCHASE_INVALID);
        }
      }
      this.logger.error(
        `subscription validation unavailable: ${String(error)}`,
      );
      throw iapError(IapErrorCode.STORE_UNAVAILABLE);
    }
  }

  private async priceText(orderId: string): Promise<string | null> {
    try {
      const price = await this.validator.orderPrice(orderId);
      return price ? formatOrderPrice(price) : null;
    } catch {
      return null;
    }
  }

  private async accountLinked(userId: string): Promise<boolean> {
    const docs = await this.providers.findActiveByUserId(userId, {
      authType: 1,
    });
    return docs.some((p) => p.authType !== AuthType.GUEST);
  }

  private async withLock<T>(key: string, run: () => Promise<T>): Promise<T> {
    const token = randomUUID();
    if (!(await this.redis.tryLock(key, token, LOCK_TTL_MS))) {
      throw iapError(IapErrorCode.VERIFY_BUSY);
    }
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof HttpException)) {
        this.logger.error(`subscription ${key}: ${String(error)}`);
      }
      throw error;
    } finally {
      await this.redis.unlock(key, token).catch(() => false);
    }
  }
}
