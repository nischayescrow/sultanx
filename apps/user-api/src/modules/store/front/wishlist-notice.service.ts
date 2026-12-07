import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { NotifTriggerService } from '@/modules/notif/notif-trigger.service';
import {
  NotifSchedulerService,
  type WishlistCheck,
} from '@/modules/notif/notif-scheduler.service';
import {
  WishlistNotice,
  WishlistNoticeDocument,
} from '../schemas/wishlist-notice.schema';
import { WeeklyIncomeService } from '../../wallet/weekly-income.service';
import type { IncomeRate } from '../../wallet/income-rate';
import { StoreContextService, type StoreContext } from './store-context.service';
import { StoreFrontService } from './store-front.service';
import type { Deal } from './discount';
import { saleBlock, storeItem } from './store-items';
import { wishEta } from './wishlist-eta';
import {
  WISH_NOTICE_TTL_MS,
  canSendThisWeek,
  pickNotice,
  wishCandidates,
  wishPushCopy,
  type WishDeal,
  type WishItemState,
  type WishNoticeKind,
} from './wishlist-notice';

/** What the daily check knows about one item today. */
export interface WishStoreState {
  sellable: boolean;
  redropId: string | null;
  /** The live discount on its RG price (ECO-05g), if any. */
  deal?: WishDeal | null;
}


export interface WishNoticeView {
  kind: string;
  item_code: string;
  item_name: string;
  /** The Store card fields "View item" opens (STO-10 / STO-03). */
  asset_type: string | null;
  asset_id: number | null;
  rarity: string | null;
  price_rc: number | null;
  price_rg: number | null;
  have: number;
  price: number;
  was: number | null;
  pct: number | null;
  /** Progress 0–100 against `price` (0 for a sale: the RG card has no bar). */
  progress: number;
  /** Days away at the Captain's ECO-04 rate (ECO-05f line); 0 when the price is covered. */
  eta_days: number;
  /** The rate `eta_days` used (Tycoon #9): own → "at your income", regular → "at a typical income". */
  basis: IncomeRate['basis'];
  expires_at: string;
}

/**
 * M22 NT-012 sender + the ECO-05e/f/g in-app card. Timing is M07's: the
 * notif scheduler runs this check at each Captain's own 19:30 local
 * (Notifications "affordability check daily 19:30 local", Maulik s49) and at
 * once on a Re-Drop (restock); the send service applies quiet hours, Ramadan
 * mode and caps. The push goes through `NotifTriggerService.push` (dedupe on
 * user + NT + trigger_ref).
 */
@Injectable()
export class WishlistNoticeService implements OnModuleInit, WishlistCheck {
  private readonly logger = new Logger(WishlistNoticeService.name);

  constructor(
    @InjectModel(WishlistNotice.name)
    private readonly notices: Model<WishlistNoticeDocument>,
    @InjectConnection() private readonly db: Connection,
    private readonly store: StoreContextService,
    @Inject(forwardRef(() => StoreFrontService))
    private readonly front: StoreFrontService,
    private readonly clock: ClockService,
    private readonly income: WeeklyIncomeService,
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif: NotifTriggerService,
    @Inject(forwardRef(() => NotifSchedulerService))
    private readonly scheduler: NotifSchedulerService,
  ) {}

  onModuleInit(): void {
    this.scheduler.setWishlistCheck(this);
  }

  /** Captains with a wishlist, in userId order (the scheduler pages them). */
  async page(after: string | null, limit: number): Promise<string[]> {
    const rows: { userId: Types.ObjectId }[] = (await this.db
      .collection('store_players')
      .find(
        {
          'wishlist.0': { $exists: true },
          ...(after ? { userId: { $gt: new Types.ObjectId(after) } } : {}),
        },
        { projection: { _id: 0, userId: 1 } },
      )
      .sort({ userId: 1 })
      .limit(limit)
      .toArray()) as never;
    return rows.map((r) => String(r.userId));
  }

  /** The live Re-Drop id (restock trigger), if any. */
  async restockId(): Promise<string | null> {
    return (await this.store.context()).redrop?.redrop.id ?? null;
  }

  /** The check for these Captains; returns the pushes queued. */
  async check(userIds: string[], mode: 'daily' | 'restock'): Promise<number> {
    const ctx = await this.store.context();
    const stateOf = this.stateFor(ctx);
    const only = mode === 'restock' ? 'stock' : undefined;
    let sent = 0;
    for (const userId of userIds) {
      try {
        if (await this.checkOne(userId, ctx.now, stateOf, only)) sent++;
      } catch (err) {
        this.logger.warn(`NT-012 check failed for one Captain: ${String(err)}`);
      }
    }
    return sent;
  }

  /** What the store says about each item today (sellable, Re-Drop, RG deal). */
  stateFor(ctx: StoreContext): (code: string) => WishStoreState {
    const resting = new Set(ctx.resting.keys());
    const redropId = ctx.redrop?.redrop.id ?? null;
    return (code) => ({
      sellable:
        saleBlock(code, ctx.rel, ctx.now, resting, ctx.redropCodes) === null,
      redropId: redropId && ctx.redropCodes.has(code) ? redropId : null,
      deal: dealOf(ctx.deals.get(code)),
    });
  }

  /** One Captain: pick at most one notice, push it, store the card. */
  async checkOne(
    userId: string,
    now: Date,
    stateOf: (code: string) => WishStoreState,
    only?: WishNoticeKind,
  ): Promise<boolean> {
    const p = await this.front.wishState(userId);
    const uid = new Types.ObjectId(userId);
    const doc = await this.notices.findOne({ userId: uid }).lean();
    const used = new Set(doc?.sent ?? []);
    const items: WishItemState[] = p.wishlist
      .map((w) => {
        const i = storeItem(w.code);
        if (!i) return null;
        const s = stateOf(i.code);
        return {
          code: i.code,
          name: i.name,
          at: w.at,
          priceRc: i.priceRc,
          priceRg: i.priceRg,
          owned: p.owned.has(i.code),
          sellable: s.sellable,
          redropId: s.redropId,
          deal: s.deal ?? null,
        };
      })
      .filter((x): x is WishItemState => x !== null);
    const { candidates, clear } = wishCandidates(items, p.rc, used);
    if (clear.length)
      await this.notices.updateOne(
        { userId: uid },
        { $pullAll: { sent: clear } },
      );
    const pick = pickNotice(
      only ? candidates.filter((c) => c.kind === only) : candidates,
    );
    const weekKey = this.clock.weekKey(now);
    if (!pick || !canSendThisWeek(doc?.weekKey ?? null, weekKey)) return false;

    // A sale card lives until the discount ends (the daily reset), never past 72 h.
    const ttlEnd = now.getTime() + WISH_NOTICE_TTL_MS;
    const expiresAt = new Date(
      pick.endsAt ? Math.min(ttlEnd, pick.endsAt.getTime()) : ttlEnd,
    );
    await this.notices.updateOne(
      { userId: uid },
      {
        $set: {
          weekKey,
          card: {
            kind: pick.kind,
            code: pick.code,
            have: pick.have,
            price: pick.price,
            was: pick.was ?? null,
            pct: pick.pct ?? null,
            at: now,
            expiresAt,
            dismissedAt: null,
          },
        },
        $addToSet: { sent: pick.key },
      },
      { upsert: true },
    );
    const copy = wishPushCopy(pick);
    await this.notif.push({
      userId,
      nt: 'NT-012',
      variant: 'A',
      triggerRef: `wish:${pick.key}`,
      vars:
        pick.kind === 'sale'
          ? {
              item_name: pick.name,
              pct: pick.pct ?? 0,
              sale_rg: pick.price,
              rg: pick.was ?? pick.price,
              id: pick.code,
            }
          : {
              item_name: pick.name,
              rc_balance: pick.have,
              price: pick.price,
              id: pick.code,
            },
      copy: { en: copy },
      expiresAt: expiresAt.toISOString(),
    });
    return true;
  }

  /** GET /store/wishlist/notice: the card while it is live and not dismissed. */
  async current(userId: string): Promise<{ data: WishNoticeView | null }> {
    const doc = await this.notices
      .findOne({ userId: new Types.ObjectId(userId) }, { card: 1 })
      .lean();
    const c = doc?.card;
    const now = this.clock.now();
    if (!c || c.dismissedAt || new Date(c.expiresAt) <= now)
      return { data: null };
    const owned = (await this.front.wishState(userId)).owned.has(c.code);
    if (owned) return { data: null };
    const item = storeItem(c.code);
    const sale = c.kind === 'sale';
    const { per_day, basis } = await this.income.rate(userId);
    return {
      data: {
        kind: c.kind,
        item_code: c.code,
        item_name: item?.name ?? c.code,
        asset_type: item?.type ?? null,
        asset_id: item?.assetId ?? null,
        rarity: item?.rarity ?? null,
        price_rc: item?.priceRc ?? null,
        price_rg: item?.priceRg ?? null,
        have: c.have,
        price: c.price,
        was: c.was ?? null,
        pct: c.pct ?? null,
        progress: sale
          ? 0
          : c.price > 0
            ? Math.min(100, Math.round((c.have / c.price) * 100))
            : 100,
        eta_days: sale
          ? 0
          : (wishEta(c.price, c.have, per_day, false).eta_days ?? 0),
        basis,
        expires_at: new Date(c.expiresAt).toISOString(),
      },
    };
  }

  /** POST /store/wishlist/notice/dismiss ("Not now", ✕, or "View item"). */
  async dismiss(userId: string): Promise<{ data: { dismissed: boolean } }> {
    const r = await this.notices.updateOne(
      { userId: new Types.ObjectId(userId), card: { $ne: null } },
      { $set: { 'card.dismissedAt': this.clock.now() } },
    );
    return { data: { dismissed: r.modifiedCount > 0 } };
  }

  async deleteByUserId(userId: string): Promise<number> {
    const r = await this.notices.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return r.deletedCount;
  }
}

function dealOf(d: Deal | undefined): WishDeal | null {
  return d ? { id: d.id, pct: d.pct, endsAt: d.endsAt } : null;
}
