import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { ClientSession, Connection, Types } from 'mongoose';
import {
  isMongoTransactionsEnabled,
  runInMongoTransaction,
} from '@/common/mongo/transaction.util';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import { CATALOG_BY_CODE } from '../../catalog/catalog.data';
import { ServerAnalyticsService } from '../../analytics/server-analytics.service';
import { RedisService } from '../../redis/redis.service';
import { WalletService } from '../../wallet/wallet.service';
import {
  insufficientBalanceError,
  isRgNegativeError,
  rgNegativeError,
} from '../../wallet/rg-negative';
import {
  LedgerAsset,
  WalletCurrency,
  WalletSource,
  type WalletApplyResult,
} from '../../wallet/types/wallet.type';
import {
  StoreFrontRepository,
  isDuplicateKey,
  type StoreOrderRow,
} from '../repositories/store-front.repository';
import {
  StoreOrderStatus,
  StoreRentalStatus,
  type StoreOrderGrantItem,
} from '../schemas/store-front.schema';
import { NEVER_DISCOUNTED_SKU, priceOf, type Deal } from '../front/discount';
import { DAY_MS } from '../front/store-calendar';
import { dropItemCodes, saleBlock, storeItem } from '../front/store-items';
import { StoreContextService } from '../front/store-context.service';
import { asSold } from '../front/earned-editions';
import { priceVersion } from '../front/price-version';
import { StoreGrantService } from './store-grant.service';
import { UserAuthProviderService } from '../../user-auth-provider/user-auth-provider.service';
import { AuthType } from '../../user-auth-provider/schemas/user-auth-provider.schema';

export type Currency = 'RC' | 'RG';

/**
 * TC-827 · Authentication #5: a guest who has not signed up (no active
 * Google / Apple provider) may not spend Royal Gold; RC spends stay open.
 * 403 with the code the client already turns into the Sign up prompt (APP-11)
 * for Battle Pass, RG packs and plate auctions.
 */
export const GUEST_MUST_LINK = 'guest_must_link';
export function guestMustLinkError(): ForbiddenException {
  return new ForbiddenException({
    code: GUEST_MUST_LINK,
    message: 'Sign up to spend Royal Gold',
  });
}

/** One spend through the pipeline (store item, Battle Pass, Event Set …). */
/**
 * Bundle SKUs: Car Set (DSC-002) `car_set:*` and Event Set (DSC-004)
 * `event_set:<eventId>:BND-###` (Kanak §34) or M24's current `set:BND-###:<eventId>`.
 * Paused for launch (Discount Engine #5): `spend` refuses them while
 * `store.bundles_enabled` is off.
 */
export const BUNDLE_SKU = /^(car_set|event_set|set):/;
const BUNDLE_KINDS = new Set(['car_set', 'event_set', 'bundle']);
export const isBundle = (d: Pick<SpendDraft, 'sku' | 'kind'>) =>
  BUNDLE_SKU.test(d.sku) || BUNDLE_KINDS.has(d.kind);

export interface SpendDraft {
  userId: string;
  /** Client idempotency key: a retry with the same key is one purchase. */
  key: string;
  /** `item:<id>`, `bp:<pass>:premium` … */
  sku: string;
  kind: string;
  itemCode: string | null;
  currency: Currency;
  listPrice: number;
  /** Server price; never from the client. */
  price: number;
  deal: Deal | null;
  meta?: Record<string, unknown>;
}

export interface SpendResult {
  order: StoreOrderRow;
  /** False when this key was already paid (replay: nothing charged). */
  created: boolean;
}

export interface PurchaseView {
  orderId: string;
  replay: boolean;
  itemCode: string | null;
  sku: string;
  currency: Currency;
  price: number;
  listPrice: number;
  deal: { id: string; instrument: string; pct: number } | null;
  granted: StoreOrderGrantItem[];
  balances: { rc: number; rg: number };
}

const KEY = /^[A-Za-z0-9:_.-]{8,100}$/;
const QUOTE_TTL_S = 600;

/**
 * BF12 · STO-11b: 409 `PRICE_CHANGED` with the price now and its version;
 * the client asks "Price changed to {new}. Buy now?" and re-buys with it.
 */
export function priceChanged(
  itemCode: string,
  currency: Currency,
  price: number,
  listPrice: number,
  version = priceVersion(itemCode, currency, price),
): ConflictException {
  return new ConflictException({
    code: 'PRICE_CHANGED',
    message: 'The price changed',
    itemCode,
    currency,
    price,
    listPrice,
    priceVersion: version,
  });
}

/** EV-005 sink per item group (Analytics). */
/** EV-005 `currency_spend.sink` of one order (exported for the M25 mapper tests). */
export function sinkOf(
  code: string | null,
  sku: string,
  earned = false,
): string {
  if (sku.startsWith('rental:')) return 'rental';
  // M25: direct-buy plates and Plate Drop Day editions (EV-005 `plate_shop`).
  if (sku.startsWith('plate:') || sku.startsWith('plate_edition:')) {
    return 'plate_shop';
  }
  if (sku.startsWith('rename:')) return 'rename_card';
  if (sku.startsWith('bp:'))
    return sku.includes('catch_up') ? 'bp_catchup' : 'bp_premium';
  if (!code) return 'other';
  const item = CATALOG_BY_CODE.get(code);
  if (!item) return 'other';
  if (earned || item.earnedEdition) return 'earned_edition';
  if (item.type === AssetType.CAR_SKIN) return 'car';
  return 'accessory';
}

/**
 * M17 · P6.7 purchase pipeline for RC / RG spend (Store Design; Currency
 * System; Handoff D4). One order = the order row (unique per user + key, the
 * idempotency anchor), the ledger debit and the grant, in ONE Mongo
 * transaction: any failure rolls all three back. A retry with the same key
 * returns the first order and charges nothing.
 *
 * Never credits: the pipeline only debits; the ledger policy refuses RC from
 * any purchase source (SEV-1). Prices come from the server catalog and the
 * Discount Engine; the client never sends a price or a total.
 *
 * Without transactions (`MONGO_TRANSACTIONS` off, local single-node Mongo):
 * the same steps in order; a failed grant gives the debit back through the
 * ledger (`refund`) and marks the order refunded.
 */
@Injectable()
export class StorePurchaseService {
  private readonly logger = new Logger(StorePurchaseService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly repo: StoreFrontRepository,
    private readonly wallet: WalletService,
    private readonly grants: StoreGrantService,
    private readonly store: StoreContextService,
    private readonly redis: RedisService,
    private readonly analytics: ServerAnalyticsService,
    private readonly providers: UserAuthProviderService,
  ) {}

  // ---------------------------------------------------------------- core

  async spend(
    draft: SpendDraft,
    apply: (
      session: ClientSession | null,
    ) => Promise<StoreOrderGrantItem[] | void>,
  ): Promise<SpendResult> {
    if (!KEY.test(draft.key)) {
      throw new BadRequestException({
        code: 'BAD_IDEMPOTENCY_KEY',
        message: 'idempotencyKey: 8–100 of A-Z a-z 0-9 : _ . -',
      });
    }
    if (draft.currency !== 'RC' && draft.currency !== 'RG') {
      throw new BadRequestException({
        code: 'CURRENCY_NOT_ACCEPTED',
        message: 'RC or RG only',
      });
    }
    if (!Number.isInteger(draft.price) || draft.price < 1) {
      throw new InternalServerErrorException({
        code: 'BAD_PRICE',
        message: 'Price must be a whole number ≥ 1',
      });
    }
    if (draft.deal && NEVER_DISCOUNTED_SKU.test(draft.sku)) {
      // Discount Engine #5: never discounted (Battle Pass Premium, Premium Plus, catch-up …).
      this.logger.error(
        `NEVER_DISCOUNTED ${draft.sku} carried deal ${draft.deal.id}`,
      );
      throw new InternalServerErrorException({
        code: 'NEVER_DISCOUNTED',
        message: `${draft.sku} is never discounted`,
      });
    }

    const prior = await this.repo.findOrder(draft.userId, draft.key);
    if (prior) return this.replay(prior, draft);

    // TC-827: guests sign up before any RG spend (Authentication #5); every
    // RG sink goes through here (store items, plates, rename cards, rentals,
    // Event Sets, Battle Pass). Nothing is written.
    if (draft.currency === 'RG' && !(await this.accountLinked(draft.userId))) {
      throw guestMustLinkError();
    }

    // M18b: while the RG balance is below zero (a refunded pack), every RG
    // spend is refused before anything is written; RC spends go on. The
    // ledger debit refuses it too (the floor check), with the same code.
    if (draft.currency === 'RG') {
      const { data: bal } = await this.wallet.getBalances(draft.userId);
      if (bal.totalRg < 0) throw rgNegativeError(bal.totalRg);
    }

    // Bundles are paused for launch (Discount Engine #5, DSC-002 / DSC-004):
    // nothing is charged while live ops keeps the switch off.
    if (isBundle(draft) && !(await this.store.bundlesEnabled())) {
      throw new ForbiddenException({
        code: 'BUNDLES_PAUSED',
        message: `${draft.sku}: bundles are paused`,
      });
    }

    const result = isMongoTransactionsEnabled()
      ? await this.inTransaction(draft, apply)
      : await this.withoutTransaction(draft, apply);
    if (result.created) {
      await this.wallet.afterGrantCommit(draft.userId, [
        draft.currency as LedgerAsset,
      ]);
      this.emitSpend(draft, result.order);
      // a rental (G07) acquires nothing: no car_acquired / first_sale
      if (draft.kind !== 'rental') {
        await this.emitAcquired(draft).catch((e: unknown) =>
          this.logger.warn(`car_acquired / drop_event not sent: ${String(e)}`),
        );
      }
    }
    return result;
  }

  /**
   * EV-017 car_acquired on a store car buy; EV-028 drop_event first_sale on
   * the first sale of an item of the live drop (one per drop, Redis counter).
   */
  private async emitAcquired(draft: SpendDraft): Promise<void> {
    const item = draft.itemCode ? CATALOG_BY_CODE.get(draft.itemCode) : null;
    if (!item) return;
    if (item.type === AssetType.CAR_SKIN) {
      this.analytics.emit({
        name: 'car_acquired',
        userId: draft.userId,
        params: {
          car_model: item.modelCode ?? '',
          car_theme: item.name,
          rarity: item.rarity ?? '',
          source: item.earnedEdition ? 'earned_edition' : 'buy',
          kit_items: item.kit?.length ?? 0,
          rc_price: draft.currency === 'RC' ? draft.price : 0,
          rg_price: draft.currency === 'RG' ? draft.price : 0,
        },
      });
    }
    const ctx = await this.store.context();
    const drop = ctx.drop?.drop;
    if (!drop) return;
    const items = dropItemCodes(drop);
    if (!items.includes(item.code)) return;
    const key = `store:drop_sales:${drop.id}`;
    const n = await this.redis.incr(key);
    if (n === 1) {
      await this.redis.pexpire(key, 60 * DAY_MS);
      this.analytics.emit({
        name: 'drop_event',
        userId: draft.userId,
        params: { action: 'first_sale', drop_id: drop.id, items: items.length },
      });
    }
  }

  private replay(prior: StoreOrderRow, draft: SpendDraft): SpendResult {
    if (prior.sku !== draft.sku) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'This key was used for another purchase',
      });
    }
    if (prior.status === StoreOrderStatus.PENDING) {
      throw new ConflictException({
        code: 'PURCHASE_PENDING',
        message: 'This purchase is still being processed',
      });
    }
    if (prior.status === StoreOrderStatus.REFUNDED) {
      throw new ConflictException({
        code: 'PURCHASE_REFUNDED',
        message: 'This purchase failed and was refunded; use a new key',
      });
    }
    return { order: prior, created: false };
  }

  private debitParams(draft: SpendDraft, orderId: Types.ObjectId) {
    return {
      userId: draft.userId,
      currency: WalletCurrency[draft.currency],
      amount: draft.price,
      source: WalletSource.STORE,
      referenceType: 'store_order',
      referenceId: String(orderId),
      idempotencyKey: `store:${String(orderId)}`,
      meta: {
        sku: draft.sku,
        itemCode: draft.itemCode,
        listPrice: draft.listPrice,
        deal: draft.deal ? { id: draft.deal.id, pct: draft.deal.pct } : null,
      },
    };
  }

  private orderRow(draft: SpendDraft, orderId: Types.ObjectId) {
    return {
      _id: orderId,
      userId: draft.userId,
      key: draft.key,
      sku: draft.sku,
      kind: draft.kind,
      itemCode: draft.itemCode,
      currency: draft.currency,
      listPrice: draft.listPrice,
      price: draft.price,
      deal: draft.deal
        ? {
            id: draft.deal.id,
            instrument: draft.deal.instrument,
            pct: draft.deal.pct,
          }
        : null,
      status: StoreOrderStatus.PENDING,
      ledgerTxId: null,
      balanceAfter: null,
      granted: [],
      meta: draft.meta ?? {},
    };
  }

  private async inTransaction(
    draft: SpendDraft,
    apply: (
      session: ClientSession | null,
    ) => Promise<StoreOrderGrantItem[] | void>,
  ): Promise<SpendResult> {
    const orderId = new Types.ObjectId();
    try {
      return await runInMongoTransaction(this.connection, async (session) => {
        const again = await this.repo.findOrder(
          draft.userId,
          draft.key,
          session,
        );
        if (again) return this.replay(again, draft);
        await this.repo.insertOrder(this.orderRow(draft, orderId), session);
        const debit = await this.wallet.debitInSession(
          this.debitParams(draft, orderId),
          session,
        );
        const granted = (await apply(session)) ?? [];
        const order = await this.repo.updateOrder(
          orderId,
          {
            status: StoreOrderStatus.COMPLETE,
            ledgerTxId: debit.transactionId,
            balanceAfter: debit.balanceAfter,
            granted,
          },
          session,
        );
        return { order: order!, created: true };
      });
    } catch (e) {
      if (isDuplicateKey(e)) {
        const won = await this.repo.findOrder(draft.userId, draft.key);
        if (won) return this.replay(won, draft);
      }
      throw e;
    }
  }

  private async withoutTransaction(
    draft: SpendDraft,
    apply: (
      session: ClientSession | null,
    ) => Promise<StoreOrderGrantItem[] | void>,
  ): Promise<SpendResult> {
    const orderId = new Types.ObjectId();
    try {
      await this.repo.insertOrder(this.orderRow(draft, orderId));
    } catch (e) {
      if (isDuplicateKey(e)) {
        const won = await this.repo.findOrder(draft.userId, draft.key);
        if (won) return this.replay(won, draft);
      }
      throw e;
    }
    let debit: WalletApplyResult;
    try {
      debit = await this.wallet.applyDebit(this.debitParams(draft, orderId));
    } catch (e) {
      await this.repo.deleteOrder(orderId);
      if (isRgNegativeError(e)) throw e;
      if (e instanceof HttpException && e.getStatus() === 400) {
        throw new BadRequestException({
          code: draft.currency === 'RC' ? 'insufficient_rc' : 'insufficient_rg',
          message: `Insufficient ${draft.currency} balance!`,
        });
      }
      throw e;
    }
    try {
      const granted = (await apply(null)) ?? [];
      const order = await this.repo.updateOrder(orderId, {
        status: StoreOrderStatus.COMPLETE,
        ledgerTxId: debit.transactionId,
        balanceAfter: debit.balanceAfter,
        granted,
      });
      return { order: order!, created: true };
    } catch (e) {
      // Give the debit back (a reversal of this order, never a purchase credit).
      await this.wallet.applyCredit({
        userId: draft.userId,
        currency: WalletCurrency[draft.currency],
        amount: draft.price,
        source: WalletSource.REFUND,
        referenceType: 'store_order_refund',
        referenceId: String(orderId),
        idempotencyKey: `store-refund:${String(orderId)}`,
        meta: { sku: draft.sku, reason: 'grant_failed' },
      });
      await this.repo.updateOrder(orderId, {
        status: StoreOrderStatus.REFUNDED,
      });
      throw e;
    }
  }

  private emitSpend(draft: SpendDraft, order: StoreOrderRow): void {
    const item = draft.itemCode
      ? CATALOG_BY_CODE.get(draft.itemCode)
      : undefined;
    this.analytics.emit({
      name: 'currency_spend',
      userId: draft.userId,
      params: {
        currency: draft.currency,
        sink: sinkOf(
          draft.itemCode,
          draft.sku,
          draft.meta?.earnedEdition === true,
        ),
        item_id: draft.itemCode ?? draft.sku,
        rarity:
          item?.rarity ??
          (typeof draft.meta?.rarity === 'string' ? draft.meta.rarity : ''),
        amount: draft.price,
        balance_after: order.balanceAfter ?? 0,
        deal_id: draft.deal?.id ?? '',
        instrument: draft.deal?.instrument ?? '',
        discount_pct: draft.deal?.pct ?? 0,
      },
    });
  }

  // ------------------------------------------------------- store items

  /** The server price for one item and currency now (STO-11). */
  private async priced(userId: string, itemCode: string, currency: Currency) {
    const listed = storeItem(itemCode);
    if (!listed) {
      throw new ForbiddenException({
        code: 'NOT_FOR_SALE',
        message: `${itemCode} is not sold in the store`,
      });
    }
    const ctx = await this.store.context();
    // M21 · STO-28: a live-ops Earned Edition sells RC only at its row's price.
    const item = asSold(ctx.earned, listed);
    const resting = new Set(ctx.resting.keys());
    const block = saleBlock(
      item.code,
      ctx.rel,
      ctx.now,
      resting,
      ctx.redropCodes,
    );
    if (block)
      throw new ForbiddenException({
        code: block,
        message: `${itemCode}: ${block}`,
      });
    const p = priceOf(item, currency, ctx.deals.get(item.code) ?? null);
    if (!p) {
      throw new BadRequestException({
        code: 'CURRENCY_NOT_ACCEPTED',
        message: `${itemCode} is not sold for ${currency}`,
      });
    }
    return { item, ctx, ...p };
  }

  /**
   * BF12 · STO-11b (Store Catalog #12): the version the player saw must be
   * the server price now; otherwise 409 `PRICE_CHANGED` with the new price
   * and version (the client shows "Price changed to {new}. Buy now?").
   * Nothing is charged. No version sent = no check (pre-BF12 clients).
   */
  private assertPriceSeen(
    itemCode: string,
    currency: Currency,
    seen: string | undefined,
    now: { price: number; list: number },
  ): void {
    if (seen === undefined) return;
    const version = priceVersion(itemCode, currency, now.price);
    if (seen === version) return;
    throw priceChanged(itemCode, currency, now.price, now.list, version);
  }

  /** STO-11 confirm: the server price, held 10 minutes as a quote. */
  async quote(
    userId: string,
    itemCode: string,
    currency: Currency,
    seenVersion?: string,
  ) {
    const { item, price, list, deal } = await this.priced(
      userId,
      itemCode,
      currency,
    );
    this.assertPriceSeen(item.code, currency, seenVersion, { price, list });
    const { data: bal } = await this.wallet.getBalances(userId);
    const balance = currency === 'RC' ? bal.totalRc : bal.totalRg;
    const quoteId = randomUUID();
    await this.redis.set(
      `store:quote:${quoteId}`,
      { userId, itemCode: item.code, currency, price },
      QUOTE_TTL_S,
    );
    return {
      data: {
        quoteId,
        itemCode: item.code,
        currency,
        price,
        listPrice: list,
        priceVersion: priceVersion(item.code, currency, price),
        deal: deal
          ? {
              id: deal.id,
              instrument: deal.instrument,
              pct: deal.pct,
              endsAt: deal.endsAt.toISOString(),
            }
          : null,
        balance,
        short: Math.max(0, price - balance),
        balanceAfter: Math.max(0, balance - price),
        expiresAt: new Date(Date.now() + QUOTE_TTL_S * 1000).toISOString(),
      },
    };
  }

  /** POST /store/purchase: one store item for RC or RG. */
  async buyItem(
    userId: string,
    body: {
      itemCode: string;
      currency: Currency;
      idempotencyKey: string;
      quoteId?: string;
      priceVersion?: string;
    },
  ): Promise<{ data: PurchaseView }> {
    const sku = `item:${body.itemCode}`;
    const prior = await this.repo.findOrder(userId, body.idempotencyKey);
    if (prior) {
      const r = this.replay(prior, { sku } as SpendDraft);
      return { data: await this.view(r.order, true) };
    }
    const { item, ctx, price, list, deal } = await this.priced(
      userId,
      body.itemCode,
      body.currency,
    );

    if (body.quoteId) {
      const raw = await this.redis.get(`store:quote:${body.quoteId}`);
      const q = raw
        ? (JSON.parse(raw) as {
            userId: string;
            itemCode: string;
            currency: string;
            price: number;
          })
        : null;
      if (
        !q ||
        q.userId !== userId ||
        q.itemCode !== item.code ||
        q.currency !== body.currency
      ) {
        throw new ConflictException({
          code: 'QUOTE_EXPIRED',
          message: 'Confirm the price again',
          price,
        });
      }
      if (q.price !== price) {
        throw priceChanged(item.code, body.currency, price, list);
      }
    }
    // BF12 · STO-11b: the price the player saw on the card / item / STO-11b.
    this.assertPriceSeen(item.code, body.currency, body.priceVersion, {
      price,
      list,
    });

    if (await this.grants.owns(userId, item.code)) {
      throw new ConflictException({
        code: 'ALREADY_OWNED',
        message: `${item.code} is already owned`,
      });
    }

    // TC-827: Sign up comes before "not enough RG" (STO-13) for a guest.
    if (body.currency === 'RG' && !(await this.accountLinked(userId))) {
      throw guestMustLinkError();
    }

    const { data: bal } = await this.wallet.getBalances(userId);
    const balance = body.currency === 'RC' ? bal.totalRc : bal.totalRg;
    if (balance < price) {
      throw insufficientBalanceError(
        body.currency,
        balance,
        `Insufficient ${body.currency} balance!`,
        { price, balance, short: price - balance },
      );
    }

    const isCar = item.type === AssetType.CAR_SKIN;
    const model = item.modelCode
      ? CATALOG_BY_CODE.get(item.modelCode)
      : undefined;
    const geometry =
      isCar && model?.assetId != null
        ? await this.grants.decalGeometry(model.assetId)
        : [];
    const at = ctx.now;
    const result = await this.spend(
      {
        userId,
        key: body.idempotencyKey,
        sku,
        kind: 'item',
        itemCode: item.code,
        currency: body.currency,
        listPrice: list,
        price,
        deal,
        ...(item.earnedEdition ? { meta: { earnedEdition: true } } : {}),
      },
      (session) => this.grants.grant(userId, item, at, session, geometry),
    );
    if (result.created) {
      await this.grants
        .afterCommit(userId, isCar)
        .catch((e: unknown) =>
          this.logger.warn(
            `Cache refresh after order ${String(result.order._id)}: ${String(e)}`,
          ),
        );
      await this.repo.incPurchase(item.code, ctx.cycle).catch(() => undefined);
      if (isCar) {
        const running = (await this.repo.rentalsOf(userId)).filter(
          (r) =>
            r.carCode === item.code &&
            (r.status === StoreRentalStatus.GRANTED ||
              r.status === StoreRentalStatus.ACTIVE),
        );
        const converted = await this.repo.convertRentals(userId, item.code, at);
        if (converted > 0) {
          // Car Trial #9: a mid-term buy converts the rental (fees not credited)
          const paid = running.find((r) => r.kind === 'paid');
          this.analytics.emit({
            name: 'rental_event',
            userId,
            params: {
              action: 'convert',
              car_model: item.modelCode ?? '',
              days: paid?.days ?? 0,
              rg: paid?.priceRg ?? 0,
              rental_n: paid?.n ?? converted,
              kind: paid ? 'paid' : 'daily',
            },
          });
        }
      }
    }
    return { data: await this.view(result.order, !result.created) };
  }

  /** GET /store/orders/:id (STO-12 Granted reads the server grant). */
  async order(
    userId: string,
    orderId: string,
  ): Promise<{ data: PurchaseView }> {
    const row = await this.repo.findOrderById(orderId, userId);
    if (!row)
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Order not found',
      });
    return { data: await this.view(row, true) };
  }

  private async view(
    order: StoreOrderRow,
    replay: boolean,
  ): Promise<PurchaseView> {
    const { data: bal } = await this.wallet.getBalances(String(order.userId));
    return {
      orderId: String(order._id),
      replay,
      itemCode: order.itemCode,
      sku: order.sku,
      currency: order.currency,
      price: order.price,
      listPrice: order.listPrice,
      deal: order.deal
        ? {
            id: order.deal.id,
            instrument: order.deal.instrument,
            pct: order.deal.pct,
          }
        : null,
      granted: (order.granted ?? []).map((g) => ({
        itemCode: g.itemCode,
        assetType: g.assetType,
        assetId: g.assetId,
        kit: Boolean(g.kit),
      })),
      balances: { rc: bal.totalRc, rg: bal.totalRg },
    };
  }

  /** Authentication / M02 `accountLinked`: any active provider other than Guest. */
  private async accountLinked(userId: string): Promise<boolean> {
    const docs = await this.providers.findActiveByUserId(userId, {
      authType: 1,
    });
    return docs.some((p) => p.authType !== AuthType.GUEST);
  }
}
