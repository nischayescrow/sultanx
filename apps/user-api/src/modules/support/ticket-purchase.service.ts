import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { RemoteConfigService } from '../config/config.service';
import {
  IapPurchase,
  IapPurchaseDocument,
} from '../iap/schemas/iap-purchase.schema';
import {
  Subscription,
  SubscriptionDocument,
} from '../iap/schemas/subscription.schema';
import { SupportRepository } from './repositories/support.repository';

/** What the ADM-21b Purchase panel shows about the ticket's order. */
export type TicketPurchaseView = {
  /** The order id the Captain's ticket carries (SET-18b), or null. */
  order_id: string | null;
  /**
   * `found` = one of this Captain's own orders matched; `not_found` = an
   * order id is on the ticket but no order of this Captain has it;
   * `none` = the ticket carries no order id.
   */
  lookup: 'found' | 'not_found' | 'none';
  /** RG pack (M18) or subscription term (M19). */
  kind: 'rg_pack' | 'subscription' | null;
  /**
   * RG pack: `pending` / `granted` / `refunded`. Subscription: the store
   * state (`active`, `canceled`, `grace`, ...) or `refunded` when this
   * term was taken back.
   */
  state: string | null;
  product_id: string | null;
  /** RG the pack granted (packs only; VIP bonus included). */
  rg: number | null;
  purchased_at: string | null;
  refunded_at: string | null;
  /**
   * Customer Support rule 8: billing disputes link to the store support
   * page (`help_centre.store_support_urls`; Android only at launch). Null =
   * not set, the button stays off.
   */
  store_support_url: string | null;
};

/**
 * BF34a #13 · ADM-21b Purchase panel (P-19): the order state of the
 * ticket's order, looked up among the ticket Captain's own purchases only,
 * plus the store support link. Read only.
 */
@Injectable()
export class TicketPurchaseService {
  constructor(
    private readonly tickets: SupportRepository,
    private readonly config: RemoteConfigService,
    @InjectModel(IapPurchase.name)
    private readonly purchases: Model<IapPurchaseDocument>,
    @InjectModel(Subscription.name)
    private readonly subscriptions: Model<SubscriptionDocument>,
  ) {}

  /** Null when the ticket does not exist. */
  async ofTicket(ticketNo: string): Promise<TicketPurchaseView | null> {
    const ticket = await this.tickets.findByNo(ticketNo);
    if (!ticket) return null;
    return this.lookup(String(ticket.userId), ticket.context?.orderId ?? null);
  }

  async lookup(
    userId: string,
    orderId: string | null,
  ): Promise<TicketPurchaseView> {
    const url = await this.storeSupportUrl();
    const base: TicketPurchaseView = {
      order_id: orderId,
      lookup: 'none',
      kind: null,
      state: null,
      product_id: null,
      rg: null,
      purchased_at: null,
      refunded_at: null,
      store_support_url: url,
    };
    const id = orderId?.trim();
    if (!id || !Types.ObjectId.isValid(userId)) return base;
    const owner = new Types.ObjectId(userId);

    const pack = await this.purchases
      .findOne({ userId: owner, orderId: id })
      .lean()
      .exec();
    if (pack) {
      return {
        ...base,
        lookup: 'found',
        kind: 'rg_pack',
        state: pack.status,
        product_id: pack.productId,
        rg: (pack.rg ?? 0) + (pack.vipBonusRg ?? 0),
        purchased_at:
          (pack.grantedAt ?? pack.createdAt ?? null)?.toISOString?.() ?? null,
        refunded_at: pack.refundedAt ? pack.refundedAt.toISOString() : null,
      };
    }

    const sub = await this.subscriptions
      .findOne({
        userId: owner,
        $or: [{ 'terms.orderId': id }, { latestOrderId: id }],
      })
      .lean()
      .exec();
    if (sub) {
      const term = (sub.terms ?? []).find((t) => t.orderId === id) ?? null;
      return {
        ...base,
        lookup: 'found',
        kind: 'subscription',
        state: term?.revokedAt ? 'refunded' : sub.state,
        product_id: sub.productId,
        purchased_at:
          (term?.startAt ?? sub.startedAt ?? null)?.toISOString?.() ?? null,
        refunded_at: term?.revokedAt ? term.revokedAt.toISOString() : null,
      };
    }
    return { ...base, lookup: 'not_found' };
  }

  private async storeSupportUrl(): Promise<string | null> {
    try {
      const cfg = await this.config.get('help_centre');
      return cfg.store_support_urls.google_play ?? null;
    } catch {
      return null;
    }
  }
}
