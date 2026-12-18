import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import { CATALOG_BY_CODE, type CatalogItem } from '../../catalog/catalog.data';
import { ServerAnalyticsService } from '../../analytics/server-analytics.service';
import { AbService } from '../../config/ab.service';
import { countryCodeOf } from '../../config/ab-hooks';
import { UserService } from '../../user/user.service';
import { AB_SOUK_CATALOG_PARAM } from '../../config/keys/ab.schema';
import { AnalyticsExposureService } from '../../analytics/analytics-exposure.service';
import { armDrops, armHoursOf, armWeekHour } from './store-drop-arms';
import { PlayerInventoryService } from '../../player-inventory/player-inventory.service';
import { RedisService } from '../../redis/redis.service';
import { WalletService } from '../../wallet/wallet.service';
import { WeeklyIncomeService } from '../../wallet/weekly-income.service';
import { StoreFrontRepository } from '../repositories/store-front.repository';
import { StoreRentalService } from '../rental/store-rental.service';
import {
  StoreTestDriveService,
  type TestDriveState,
} from '../rental/store-test-drive.service';
import { canRent, canTestDrive, rentPrices } from '../rental/rental-rules';
import { StoreRentalStatus } from '../schemas/store-front.schema';
import { currentDrop, DAY_MS, nextRedropSlot } from './store-calendar';
import {
  protectedAmong,
  REST_PROTECTION_TEXT,
  restProtection,
} from './rest-protection';
import { priceOf } from './discount';
import {
  ACCESSORY_TYPES,
  CATALOG_ORDER,
  IDENTITY_TYPES,
  STORE_ITEMS,
  dropItemCodes,
  groupOf,
  inDropWindow,
  isReleased,
  rarityRank,
  saleBlock,
  storeItem,
} from './store-items';
import {
  StoreContextService,
  type SharedSlots,
  type StoreContext,
} from './store-context.service';
import {
  boughtByType,
  curatedProposals,
  forYou,
  personalPedestals,
  playerSouk,
  restCandidates,
  type PedestalSlot,
} from './surfacing';
import {
  kitOf,
  ownedCodes,
  toCard,
  type CardTag,
  type StoreCard,
} from './store-views';
import { asSold } from './earned-editions';
import { canWish, soonestFirst, wishEta } from './wishlist-eta';

export type CatalogSort =
  'top' | 'price_desc' | 'price_asc' | 'rarity_desc' | 'rarity_asc';
export type ArchiveSort = 'wanted' | 'rarity_desc' | 'rarity_asc';

export interface ListQuery {
  sort?: string;
  rarity?: string;
  currency?: string;
  q?: string;
  type?: string;
}

interface Player {
  userId: string;
  owned: Set<string>;
  rc: number;
  rg: number;
  wishlist: { code: string; at: Date }[];
  views: { code: string; at: Date }[];
  /** BF18: cars whose STO-08 nudge was already shown. */
  rentNudged: Set<string>;
}

const PEDESTAL_TAG: Record<PedestalSlot, string> = {
  mirage: 'MIRAGE',
  debut: 'DEBUT',
  curated: 'PICKED',
};

/** Votes rank: top this many voted resting items get MOST WANTED (counts never shown). */
const MOST_WANTED_TOP = 3;

/**
 * M17 · Store front views (STO-01…05, 09, 10, 18, 19, 28, 30). Owned items
 * never show (Store Catalog #2); every slot backfills per player
 * (Surfacing #10, #12, #16). Prices are the server's (with live deals).
 */
/** G07 per-Captain trial state for some cars. */
interface Trial {
  td: Map<string, TestDriveState>;
  rented: Set<string>;
  cards: Set<string>;
}

@Injectable()
export class StoreFrontService {
  private readonly logger = new Logger(StoreFrontService.name);

  constructor(
    private readonly store: StoreContextService,
    private readonly repo: StoreFrontRepository,
    private readonly inventory: PlayerInventoryService,
    private readonly wallet: WalletService,
    private readonly rentals: StoreRentalService,
    private readonly redis: RedisService,
    private readonly analytics: ServerAnalyticsService,
    private readonly testDrives: StoreTestDriveService,
    private readonly income: WeeklyIncomeService,
    private readonly ab: AbService,
    @Optional() private readonly exposures?: AnalyticsExposureService,
    @Optional()
    @Inject(forwardRef(() => UserService))
    private readonly users?: UserService,
  ) {}

  /**
   * BF26 EX-011: the Captain's market, the switchback unit's country: the
   * Play store country saved on the Captain (`storeCountry`, BF16, Player
   * Profile #17). Read only while a country × drop test is live; unknown =
   * the live drop time (control).
   */
  async marketCountryOf(userId: string): Promise<string | null> {
    if (!this.users || !(await this.ab.countryDropLive())) return null;
    const u = await this.users.findLeanById(userId, { storeCountry: 1 });
    return countryCodeOf(
      (u as { storeCountry?: unknown } | null)?.storeCountry,
    );
  }

  private readonly dropExposed = new Set<string>();

  /**
   * BF26 EX-011: the store context with this country's switchback drop
   * times, and EV-039 once per Captain at their first Store read after a
   * test drop went live for them (A/B Specs exposure: drop_event golive).
   * Null when no live arm moves a drop for the country.
   */
  private async dropArmContext(
    userId: string,
    country: string,
  ): Promise<StoreContext | null> {
    const arms = await this.ab.countryDropArms(country);
    if (arms.size === 0) return null;
    const hours = armHoursOf(arms);
    const live = await this.store.context();
    const drops = armDrops(live.cfg.drops, hours);
    const ctx =
      hours.size === 0
        ? live
        : await this.store.context({
            drops,
            dropHourGst: armWeekHour(
              drops,
              hours,
              live.now,
              live.cfg.drop_hour_gst,
            ),
          });
    const cur = currentDrop(drops, ctx.now);
    const exp = cur ? arms.get(cur.drop.id) : undefined;
    if (exp && !exp.arm.paused && this.exposures) {
      const key = `${exp.expId}:${userId}`;
      if (!this.dropExposed.has(key)) {
        if (this.dropExposed.size >= 20_000) this.dropExposed.clear();
        this.dropExposed.add(key);
        void this.exposures
          .exposeOnce(userId, exp.expId, exp.arm.variant)
          .catch(() => undefined);
      }
    }
    return ctx;
  }

  /**
   * The store context as this Captain sees it: M25 EX-026 may switch the
   * Souk Catalog tab off (or on) for players in its variant. Everyone else,
   * the control arm, a paused test and a registry read failure get the live
   * `store.souk_catalog_enabled` (default on, Maulik Q7c).
   */
  private async playerContext(userId: string): Promise<StoreContext> {
    const country = await this.marketCountryOf(userId).catch(() => null);
    const [ctx, catalog] = await Promise.all([
      (country
        ? this.dropArmContext(userId, country)
        : Promise.resolve(null)
      ).then((armed) => armed ?? this.store.context()),
      this.ab.paramFor(userId, AB_SOUK_CATALOG_PARAM),
    ]);
    if (
      typeof catalog !== 'boolean' ||
      catalog === ctx.cfg.souk_catalog_enabled
    ) {
      return ctx;
    }
    return { ...ctx, cfg: { ...ctx.cfg, souk_catalog_enabled: catalog } };
  }

  /**
   * G07: the Captain's Test Drive state for some cars, the cars they rent
   * now, and the pedestal cars that get the NT-014 card.
   */
  private async trial(
    userId: string,
    codes: readonly string[],
  ): Promise<Trial> {
    const now = Date.now();
    const [states, rows, cards] = await Promise.all([
      Promise.all(
        codes.map(
          async (c) => [c, await this.testDrives.stateOf(userId, c)] as const,
        ),
      ),
      this.repo.rentalsOf(userId),
      this.testDrives.cardCars(userId, codes),
    ]);
    return {
      td: new Map(states),
      rented: new Set(
        rows
          .filter(
            (r) =>
              r.status === StoreRentalStatus.ACTIVE &&
              r.endsAt &&
              new Date(r.endsAt).getTime() > now,
          )
          .map((r) => r.carCode),
      ),
      cards: new Set(cards),
    };
  }

  // ------------------------------------------------------------- shared

  /** M22 NT-012 daily check: owned codes, RC balance and the wishlist (read only). */
  async wishState(
    userId: string,
  ): Promise<Pick<Player, 'owned' | 'rc' | 'wishlist'>> {
    const p = await this.player(userId);
    return { owned: p.owned, rc: p.rc, wishlist: p.wishlist };
  }

  private async player(userId: string): Promise<Player> {
    const [inv, bal, sp] = await Promise.all([
      this.inventory
        .findByUserIdMongoDoc(userId)
        .then((d) => d as unknown as Record<string, unknown>)
        .catch(() => null),
      this.wallet.getBalances(userId),
      this.repo.player(userId),
    ]);
    return {
      userId,
      owned: ownedCodes(inv),
      rc: bal.data.totalRc,
      rg: bal.data.totalRg,
      wishlist: (sp?.wishlist ?? []).map((w) => ({
        code: w.code,
        at: new Date(w.at),
      })),
      views: (sp?.views ?? []).map((v) => ({
        code: v.code,
        at: new Date(v.at),
      })),
      rentNudged: new Set((sp?.rentNudged ?? []).map((n) => n.code)),
    };
  }

  private card(
    ctx: StoreContext,
    p: Player,
    item: CatalogItem,
    tag: CardTag,
  ): StoreCard {
    return toCard(
      asSold(ctx.earned, item),
      ctx.deals.get(item.code) ?? null,
      tag,
      p.wishlist.some((w) => w.code === item.code),
    );
  }

  /** Catalog-card tag (Store Design #2, #23): NEW > BACK > READY TO OWN. */
  private catalogTag(ctx: StoreContext, p: Player, item: CatalogItem): CardTag {
    if (
      inDropWindow(ctx.rel, item.code, ctx.now) &&
      item.type === AssetType.CAR_SKIN
    )
      return 'NEW';
    if (ctx.returned.has(item.code)) return 'BACK';
    if (
      item.type === AssetType.CAR_SKIN &&
      item.priceRc !== null &&
      p.rc >= item.priceRc
    ) {
      return 'READY_TO_OWN';
    }
    return null;
  }

  /** Souk card tag (#3): DEAL · FOR YOU · BACK · NEW. */
  private soukTag(
    ctx: StoreContext,
    item: CatalogItem,
    forYou: boolean,
  ): CardTag {
    if (ctx.deals.has(item.code)) return 'DEAL';
    if (forYou) return 'FOR_YOU';
    if (ctx.returned.has(item.code)) return 'BACK';
    if (inDropWindow(ctx.rel, item.code, ctx.now)) return 'NEW';
    return null;
  }

  private item(code: string): CatalogItem {
    const item = storeItem(code);
    if (!item)
      throw new NotFoundException({
        code: 'ITEM_NOT_FOUND',
        message: `${code} is not in the store`,
      });
    return item;
  }

  /** One shared view per player per slot period (performance score views). */
  private async countViews(
    userId: string,
    slot: string,
    period: string,
    codes: string[],
    cycle: number,
  ) {
    if (!codes.length) return;
    try {
      const fresh = await this.redis.tryLock(
        `store:seen:${slot}:${period}:${userId}`,
        '1',
        2 * DAY_MS,
      );
      if (fresh) await this.repo.incViews(codes, cycle);
    } catch (e) {
      this.logger.debug(`view count skipped: ${String(e)}`);
    }
  }

  private dropView(ctx: StoreContext, p: Player) {
    if (!ctx.drop) return null;
    const car = storeItem(ctx.drop.drop.cars[0]);
    return {
      /** Internal drop id (analytics drop_id; never shown in the UI). */
      id: ctx.drop.drop.id,
      name: ctx.drop.drop.name,
      opensAt: ctx.drop.opensAt.toISOString(),
      endsAt: ctx.drop.endsAt.toISOString(),
      /** BF80: 'redrop' | 'car_of_week' | null (the game writes the label, BF79). */
      featured: ctx.drop.drop.featured ?? null,
      // An earlier car is not new: no NEW tag (Store Design #9).
      car: car
        ? this.card(ctx, p, car, ctx.drop.drop.featured ? null : 'NEW')
        : null,
      owned: car ? p.owned.has(car.code) : false,
      kit: car ? kitOf(car) : [],
      /** Launch line-up or extra themes of the drop. */
      also: ctx.drop.drop.cars
        .slice(1)
        .map((c) => storeItem(c))
        .filter((c): c is CatalogItem => Boolean(c) && !p.owned.has(c!.code))
        .map((c) => this.card(ctx, p, c, 'NEW')),
    };
  }

  private nextDropView(ctx: StoreContext) {
    if (!ctx.next) return null;
    const car = CATALOG_BY_CODE.get(ctx.next.cars[0]);
    const model = car?.modelCode
      ? CATALOG_BY_CODE.get(car.modelCode)
      : undefined;
    // Teased with a silhouette and the date (#6): the name stays hidden.
    return {
      at: ctx.next.at,
      /** BF80: 'redrop' | 'car_of_week' | null. */
      featured: ctx.next.featured ?? null,
      carCode: car?.code ?? null,
      modelCode: car?.modelCode ?? null,
      modelAssetId: model?.assetId ?? null,
      assetId: car?.assetId ?? null,
    };
  }

  private redropView(ctx: StoreContext, p: Player) {
    if (!ctx.redrop) return null;
    return {
      name: ctx.redrop.redrop.name,
      endsAt: ctx.redrop.endsAt.toISOString(),
      items: ctx.redrop.redrop.items
        .map((c) => storeItem(c))
        .filter((i): i is CatalogItem => Boolean(i) && !p.owned.has(i!.code))
        .map((i) => this.card(ctx, p, i, 'BACK')),
    };
  }

  /** The pedestal cars this Captain sees (owned ones replaced). */
  private pedestalCodes(p: Player, slots: SharedSlots): string[] {
    return personalPedestals(slots.pedestals, slots.carRank, p.owned).map(
      (x) => x.code,
    );
  }

  private pedestalView(
    ctx: StoreContext,
    p: Player,
    slots: SharedSlots,
    trial?: Trial,
  ) {
    return personalPedestals(slots.pedestals, slots.carRank, p.owned).map(
      (ped) => {
        const item = storeItem(ped.code)!;
        const td = this.testDrive(
          ctx,
          item,
          trial?.rented.has(item.code) ? 'rented' : 'buyable',
          trial?.td.get(item.code),
        );
        return {
          slot: ped.slot,
          slotTag: PEDESTAL_TAG[ped.slot],
          backfilled: ped.backfilled,
          card: this.card(ctx, p, item, this.catalogTag(ctx, p, item)),
          testDrive: td,
          // NT-014: the Test Drive card on the pedestal car (Ashish 2026-10-22)
          testDriveCard: td.available && Boolean(trial?.cards.has(item.code)),
        };
      },
    );
  }

  private stripView(
    ctx: StoreContext,
    p: Player,
    slots: SharedSlots,
  ): StoreCard[] {
    const want = slots.strip.shared.length;
    // The strip shows other cars than this week's pedestals (Surfacing #2:
    // 4 pedestals + the strip), and never an owned car.
    const onPedestal = new Set(slots.pedestals.map((x) => x.code));
    const codes = [...slots.strip.shared, ...slots.strip.backfill].filter(
      (c, i, all) =>
        all.indexOf(c) === i && !p.owned.has(c) && !onPedestal.has(c),
    );
    return codes
      .slice(0, want)
      .map((c) => storeItem(c)!)
      .map((i) => this.card(ctx, p, i, this.catalogTag(ctx, p, i)));
  }

  private soukView(
    ctx: StoreContext,
    p: Player,
    slots: SharedSlots,
    bought: readonly string[] = [],
  ) {
    const s = ctx.cfg.surfacing;
    // Shared 6: owned items backfill from the shared order; an owned Daily
    // Deal shows the next shared item at its normal price (#16). The
    // Spotlight item never repeats on the shelf, and the shelf keeps its
    // RC-priced minimum after the swaps (Store Catalog #3).
    const mine = playerSouk({
      shared: slots.souk.shared,
      backfill: slots.souk.backfill,
      spotlight: slots.spotlight.map((x) => x.code),
      owned: p.owned,
      dealCode: ctx.dailyDeal?.code ?? null,
      rcMin: s.souk_rc_min,
      item: (c) => storeItem(c) ?? null,
    });
    const sharedCodes = mine.shared;
    const spotlight = mine.spotlight
      ? (slots.spotlight.find((x) => x.code === mine.spotlight) ?? null)
      : null;
    const shelfSet = new Set([
      ...sharedCodes,
      ...(spotlight ? [spotlight.code] : []),
    ]);
    const fy = forYou({
      pool: ctx.soukPool,
      stat: (c) => this.store.stat(ctx, c),
      owned: p.owned,
      shelf: shelfSet,
      wishlist: p.wishlist,
      views: p.views,
      boughtByType: boughtByType(bought, (c) => storeItem(c) ?? null),
      balances: { rc: p.rc, rg: p.rg },
      count: s.souk_for_you,
      viewDays: s.for_you_view_days,
      now: ctx.now,
    });
    const shelf = [
      ...sharedCodes.map((c) => {
        const i = storeItem(c)!;
        const deal = ctx.dailyDeal?.code === c;
        return {
          slot: deal ? 'deal' : 'shared',
          card: this.card(ctx, p, i, this.soukTag(ctx, i, false)),
        };
      }),
      ...fy.map((c) => {
        const i = storeItem(c)!;
        return {
          slot: 'for_you',
          card: this.card(ctx, p, i, ctx.deals.has(c) ? 'DEAL' : 'FOR_YOU'),
        };
      }),
    ];
    return {
      spotlight: spotlight
        ? {
            tag: spotlight.tag,
            card: this.card(ctx, p, storeItem(spotlight.code)!, null),
          }
        : null,
      shelf,
      nextShelfAt: ctx.nextDayAt.toISOString(),
      dealEndsAt: ctx.dailyDeal
        ? ctx.dailyDeal.deal.endsAt.toISOString()
        : null,
    };
  }

  private saleView(ctx: StoreContext, p: Player) {
    if (!ctx.sale) return null;
    return {
      id: ctx.sale.id,
      name: ctx.sale.name,
      endsAt: ctx.sale.endsAt.toISOString(),
      // Only items that carry the sale price now (a Re-Drop item stays at
      // full price; an owned item never shows).
      items: ctx.sale.codes
        .filter(
          (c) =>
            !p.owned.has(c) && ctx.deals.get(c)?.instrument === 'seasonal_sale',
        )
        .map((c) => storeItem(c))
        .filter((i): i is CatalogItem => Boolean(i))
        .map((i) => this.card(ctx, p, i, 'DEAL')),
    };
  }

  private rail(ctx: StoreContext) {
    return {
      /** Featured: a dot in Re-Drop week (Store Design #23); 'New drop' in a drop week. */
      featuredDot: Boolean(ctx.redrop),
      newDrop: Boolean(ctx.drop),
      /** Souk: Sale dot while a seasonal sale is live (DSC-005). */
      soukSale: Boolean(ctx.sale),
      soukCatalog: ctx.cfg.souk_catalog_enabled,
    };
  }

  private testDrive(
    ctx: StoreContext,
    item: CatalogItem,
    state = 'buyable',
    td?: TestDriveState,
  ) {
    // Store Catalog #1: every purchasable car offers a Test Drive; Limited
    // cars outside their sale window (incl. the Archive), owned and rented
    // cars never do. G07 (Ashish 2026-10-22): a per-car budget counted while
    // driving; `remainingS` shows on the Store, `available` while some is left.
    const block = saleBlock(
      item.code,
      ctx.rel,
      ctx.now,
      new Set(ctx.resting.keys()),
      ctx.redropCodes,
    );
    const eligible = state === 'buyable' && canTestDrive(item, block);
    return {
      eligible,
      available: eligible && (td ? td.remainingS > 0 : true),
      budgetS: td?.budgetS ?? null,
      usedS: td?.usedS ?? null,
      remainingS: td?.remainingS ?? null,
    };
  }

  // ------------------------------------------------------------- screens

  /** STO-01 Store front (+ Re-Drop band, STO-19). */
  async front(userId: string) {
    const ctx = await this.playerContext(userId);
    const [p, slots, bought] = await Promise.all([
      this.player(userId),
      this.store.slots(ctx),
      this.repo.purchasedItems(userId),
    ]);
    await Promise.all([
      this.dropEvents(ctx, userId, false),
      this.countViews(
        userId,
        'pedestals',
        ctx.weekStart.toISOString(),
        slots.pedestals.map((x) => x.code),
        ctx.cycle,
      ),
      this.countViews(userId, 'souk', ctx.dayKey, slots.souk.shared, ctx.cycle),
    ]);
    return {
      data: {
        serverTime: ctx.now.toISOString(),
        drop: this.dropView(ctx, p),
        redrop: this.redropView(ctx, p),
        showroom: {
          pedestals: this.pedestalView(
            ctx,
            p,
            slots,
            await this.trial(userId, this.pedestalCodes(p, slots)),
          ),
          featured: this.stripView(ctx, p, slots),
        },
        souk: this.soukView(ctx, p, slots, bought),
        sale: this.saleView(ctx, p),
        footer: { nextDrop: this.nextDropView(ctx), auction: null },
        rail: this.rail(ctx),
      },
    };
  }

  /** STO-02 Drop page + next-drop teaser. */
  async drop(userId: string) {
    const ctx = await this.playerContext(userId);
    const p = await this.player(userId);
    await this.dropEvents(ctx, userId, true);
    return {
      data: {
        serverTime: ctx.now.toISOString(),
        drop: this.dropView(ctx, p),
        nextDrop: this.nextDropView(ctx),
        rail: this.rail(ctx),
      },
    };
  }

  /**
   * EV-028 drop_event: `golive` once per drop (the first Store read after
   * 8 PM GST Thursday), `view` per drop page open.
   */
  private async dropEvents(ctx: StoreContext, userId: string, view: boolean) {
    const drop = ctx.drop?.drop;
    if (!drop) return;
    const items = dropItemCodes(drop).length;
    try {
      const key = `store:drop_live:${drop.id}`;
      if ((await this.redis.incr(key)) === 1) {
        await this.redis.pexpire(key, 60 * DAY_MS);
        this.analytics.emit({
          name: 'drop_event',
          userId,
          params: { action: 'golive', drop_id: drop.id, items },
        });
      }
    } catch (e) {
      this.logger.warn(`drop_event golive not sent: ${String(e)}`);
    }
    if (view) {
      this.analytics.emit({
        name: 'drop_event',
        userId,
        params: { action: 'view', drop_id: drop.id, items },
      });
    }
  }

  /** STO-03 Showroom floor (Spotlight Turntable, 1–4 cars). */
  async showroom(userId: string) {
    const ctx = await this.playerContext(userId);
    const [p, slots] = await Promise.all([
      this.player(userId),
      this.store.slots(ctx),
    ]);
    await this.countViews(
      userId,
      'pedestals',
      ctx.weekStart.toISOString(),
      slots.pedestals.map((x) => x.code),
      ctx.cycle,
    );
    return {
      data: {
        serverTime: ctx.now.toISOString(),
        weekEndsAt: ctx.weekEnd.toISOString(),
        pedestals: this.pedestalView(
          ctx,
          p,
          slots,
          await this.trial(userId, this.pedestalCodes(p, slots)),
        ),
        rail: this.rail(ctx),
      },
    };
  }

  private filterSort(
    items: CatalogItem[],
    q: ListQuery,
    top: (a: CatalogItem, b: CatalogItem) => number,
  ): CatalogItem[] {
    const rarities = (q.rarity ?? '')
      .split(',')
      .map((r) => r.trim().toLowerCase())
      .filter(Boolean);
    const cur = (q.currency ?? '').toUpperCase();
    const text = (q.q ?? '').trim().toLowerCase();
    let out = items.filter(
      (i) =>
        (!rarities.length || rarities.includes(i.rarity ?? '')) &&
        (cur !== 'RC' || i.priceRc !== null) &&
        (cur !== 'RG' || i.priceRg !== null) &&
        (!text || i.name.toLowerCase().includes(text)),
    );
    const price = (i: CatalogItem) =>
      i.priceRg !== null ? i.priceRg * 10 : (i.priceRc ?? 0);
    switch (q.sort as CatalogSort | undefined) {
      case 'price_desc':
        out = out.sort((a, b) => price(b) - price(a) || top(a, b));
        break;
      case 'price_asc':
        out = out.sort((a, b) => price(a) - price(b) || top(a, b));
        break;
      case 'rarity_desc':
        out = out.sort((a, b) => rarityRank(b) - rarityRank(a) || top(a, b));
        break;
      case 'rarity_asc':
        out = out.sort((a, b) => rarityRank(a) - rarityRank(b) || top(a, b));
        break;
      default:
        out = out.sort(top);
    }
    return out;
  }

  /**
   * STO-04 / 04b Showroom Catalog: every released car the player doesn't own
   * in one grid; Featured strip on top from 9 active cars (Surfacing #2);
   * default 'Top picks' = config ranking, else interest (Surfacing #30).
   */
  async catalog(userId: string, q: ListQuery) {
    const ctx = await this.playerContext(userId);
    const [p, slots] = await Promise.all([
      this.player(userId),
      this.store.slots(ctx),
    ]);
    const picks =
      ctx.cfg.top_picks.find((t) => t.segment === 'default') ??
      ctx.cfg.top_picks[0];
    const rank = new Map<string, number>();
    (picks?.order ?? []).forEach((c, i) => rank.set(c, i));
    slots.carRank.forEach((c, i) => {
      if (!rank.has(c)) rank.set(c, 1000 + i);
    });
    const top = (a: CatalogItem, b: CatalogItem) =>
      (rank.get(a.code) ?? 9999) - (rank.get(b.code) ?? 9999) ||
      (CATALOG_ORDER.get(a.code) ?? 0) - (CATALOG_ORDER.get(b.code) ?? 0);
    const cars = this.filterSort(
      ctx.carPool.filter((i) => !p.owned.has(i.code)),
      q,
      top,
    );
    const featured = this.stripView(ctx, p, slots);
    await this.countViews(
      userId,
      'strip',
      slots.strip.period,
      slots.strip.shared,
      ctx.cycle,
    );
    return {
      data: {
        serverTime: ctx.now.toISOString(),
        poolSize: ctx.carPool.length,
        featured,
        featuredEndsAt: slots.strip.endsAt.toISOString(),
        cars: cars.map((i) => this.card(ctx, p, i, this.catalogTag(ctx, p, i))),
        total: cars.length,
        rail: this.rail(ctx),
      },
    };
  }

  /** STO-09 Souk · Today (shelf, Daily Deal, For You, Spotlight; Sale banner + row). */
  async souk(userId: string) {
    const ctx = await this.playerContext(userId);
    const [p, slots, bought] = await Promise.all([
      this.player(userId),
      this.store.slots(ctx),
      this.repo.purchasedItems(userId),
    ]);
    await this.countViews(
      userId,
      'souk',
      ctx.dayKey,
      slots.souk.shared,
      ctx.cycle,
    );
    return {
      data: {
        serverTime: ctx.now.toISOString(),
        ...this.soukView(ctx, p, slots, bought),
        sale: this.saleView(ctx, p),
        rail: this.rail(ctx),
      },
    };
  }

  /**
   * STO-09b / 09c Souk Accessories / Identity: every released item of the
   * group the player doesn't own (no kit, no resting), with a side list of
   * types in Garage order (types with no items hidden). One config switch
   * turns both tabs off (Store Design #24).
   */
  async soukCatalog(userId: string, group: string, q: ListQuery) {
    if (group !== 'accessories' && group !== 'identity') {
      throw new NotFoundException({
        code: 'GROUP_NOT_FOUND',
        message: 'accessories or identity',
      });
    }
    const ctx = await this.playerContext(userId);
    if (!ctx.cfg.souk_catalog_enabled) {
      return {
        data: {
          enabled: false,
          types: [],
          items: [],
          total: 0,
          rail: this.rail(ctx),
        },
      };
    }
    const p = await this.player(userId);
    const order = group === 'accessories' ? ACCESSORY_TYPES : IDENTITY_TYPES;
    const pool = ctx.soukPool.filter(
      (i) => groupOf(i) === group && !p.owned.has(i.code),
    );
    const types = order
      .map((t) => ({
        type: t,
        count: pool.filter((i) => i.type === t).length,
      }))
      .filter((t) => t.count > 0);
    const byType = q.type ? pool.filter((i) => i.type === q.type) : pool;
    const top = (a: CatalogItem, b: CatalogItem) =>
      order.indexOf(a.type!) - order.indexOf(b.type!) ||
      rarityRank(a) - rarityRank(b) ||
      (CATALOG_ORDER.get(a.code) ?? 0) - (CATALOG_ORDER.get(b.code) ?? 0);
    const items = this.filterSort(byType, q, top);
    return {
      data: {
        enabled: true,
        types,
        items: items.map((i) =>
          this.card(ctx, p, i, this.soukTag(ctx, i, false)),
        ),
        total: items.length,
        rail: this.rail(ctx),
      },
    };
  }

  /** STO-30 Stickers: every sticker for sale in one grid (no side list). */
  async stickers(userId: string, q: ListQuery) {
    const ctx = await this.playerContext(userId);
    const p = await this.player(userId);
    const top = (a: CatalogItem, b: CatalogItem) =>
      rarityRank(a) - rarityRank(b) ||
      (CATALOG_ORDER.get(a.code) ?? 0) - (CATALOG_ORDER.get(b.code) ?? 0);
    const items = this.filterSort(
      ctx.stickerPool.filter((i) => !p.owned.has(i.code)),
      q,
      top,
    );
    return {
      data: {
        items: items.map((i) =>
          this.card(ctx, p, i, this.soukTag(ctx, i, false)),
        ),
        total: items.length,
        owned: [...p.owned].filter(
          (c) => CATALOG_BY_CODE.get(c)?.type === AssetType.STICKER,
        ).length,
        rail: this.rail(ctx),
      },
    };
  }

  /**
   * STO-18 Archive: resting cars (Showroom tab) or resting accessories and
   * other items (Souk tab). Dimmed cards, no price; one tag: MOST WANTED
   * (top-voted; counts never shown) or RE-DROP READY (rested 60+ days).
   */
  async archive(userId: string, space: string, q: ListQuery) {
    const ctx = await this.playerContext(userId);
    const p = await this.player(userId);
    const cars = space === 'cars';
    const rows = [...ctx.resting.entries()]
      .map(([code, r]) => ({ item: storeItem(code), ...r }))
      .filter(
        (r): r is typeof r & { item: CatalogItem } =>
          Boolean(r.item) &&
          !p.owned.has(r.item!.code) &&
          (r.item!.type === AssetType.CAR_SKIN) === cars,
      );
    const counts = await this.repo.voteCounts(
      new Map(rows.map((r) => [r.item.code, r.round])),
    );
    const voted = new Set(
      (await this.repo.votedBy(userId))
        .filter((v) => ctx.resting.get(v.itemCode)?.round === v.cycle)
        .map((v) => v.itemCode),
    );
    const wanted = new Set(
      [...counts.entries()]
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, MOST_WANTED_TOP)
        .map(([c]) => c),
    );
    const minRest = ctx.cfg.surfacing.rest_min_days * DAY_MS;
    const tagOf = (code: string, restedAt: Date): CardTag =>
      wanted.has(code)
        ? 'MOST_WANTED'
        : ctx.now.getTime() - restedAt.getTime() >= minRest
          ? 'REDROP_READY'
          : null;
    const rarities = (q.rarity ?? '')
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
    const text = (q.q ?? '').trim().toLowerCase();
    const list = rows
      .filter(
        (r) =>
          (!rarities.length || rarities.includes(r.item.rarity ?? '')) &&
          (!text || r.item.name.toLowerCase().includes(text)),
      )
      .sort((a, b) => {
        if (q.sort === 'rarity_desc')
          return rarityRank(b.item) - rarityRank(a.item);
        if (q.sort === 'rarity_asc')
          return rarityRank(a.item) - rarityRank(b.item);
        return (
          (counts.get(b.item.code) ?? 0) - (counts.get(a.item.code) ?? 0) ||
          (CATALOG_ORDER.get(a.item.code) ?? 0) -
            (CATALOG_ORDER.get(b.item.code) ?? 0)
        );
      });
    return {
      data: {
        serverTime: ctx.now.toISOString(),
        nextRedropAt: ctx.nextRedrop?.at ?? null,
        items: list.map((r) => {
          const card = this.card(
            ctx,
            p,
            r.item,
            tagOf(r.item.code, r.restedAt),
          );
          return {
            card: {
              ...card,
              priceRc: null,
              priceRg: null,
              listRg: null,
              priceVersionRc: null,
              priceVersionRg: null,
              deal: null,
            },
            voted: voted.has(r.item.code),
            restedAt: r.restedAt.toISOString(),
            // Store Design #11: resting Epic+ cars stay rentable (G07); Limited and Rare never.
            rentable: cars && rarityRank(r.item) >= 3 && !r.item.limited,
          };
        }),
        rail: this.rail(ctx),
      },
    };
  }

  /** POST /store/archive/:code/vote — free, one per item per player (Store Design #12). */
  async vote(userId: string, code: string) {
    const ctx = await this.playerContext(userId);
    const rest = ctx.resting.get(code);
    if (!rest)
      throw new ConflictException({
        code: 'NOT_RESTING',
        message: `${code} is not in the Archive`,
      });
    const created = await this.repo.vote(userId, code, rest.round);
    if (created) {
      const total =
        (await this.repo.voteCounts(new Map([[code, rest.round]]))).get(code) ??
        1;
      this.analytics.emit({
        name: 'redrop_vote',
        userId,
        params: { item_id: code, votes_total: total },
      });
    }
    return { data: { itemCode: code, voted: true, created } };
  }

  /** STO-28 Earned Editions: RC-only prestige line (catalog flag or the live-ops `earned_editions` rows; roster SX-093 not authored yet). */
  async earned(userId: string) {
    const ctx = await this.playerContext(userId);
    const p = await this.player(userId);
    const items = STORE_ITEMS.map((i) => asSold(ctx.earned, i)).filter(
      (i) =>
        i.earnedEdition &&
        isReleased(ctx.rel, i.code, ctx.now) &&
        !p.owned.has(i.code),
    );
    return {
      data: {
        items: items.map((i) => this.card(ctx, p, i, 'EARNED')),
        total: items.length,
        rail: this.rail(ctx),
      },
    };
  }

  /**
   * STO-05 car detail / STO-10 item detail: prices (with a live deal), the
   * state, the kit (cars), rental / test drive eligibility and the Day 5
   * free rental of this car. Records the view (For You, interest).
   */
  async detail(userId: string, code: string, surface?: string) {
    const listed = this.item(code);
    const ctx = await this.playerContext(userId);
    const item = asSold(ctx.earned, listed);
    const p = await this.player(userId);
    const resting = new Set(ctx.resting.keys());
    const block = saleBlock(
      item.code,
      ctx.rel,
      ctx.now,
      resting,
      ctx.redropCodes,
    );
    const owned = p.owned.has(item.code);
    const state = owned
      ? 'owned'
      : block === 'RESTING' || block === 'LIMITED_ENDED'
        ? 'resting'
        : block === 'NOT_RELEASED'
          ? 'not_released'
          : block
            ? 'not_for_sale'
            : 'buyable';
    if (state === 'not_released') {
      throw new NotFoundException({
        code: 'ITEM_NOT_FOUND',
        message: `${code} is not in the store`,
      });
    }
    const isCar = item.type === AssetType.CAR_SKIN;
    // ECO-05: the Captain's days-away rate (own 7-day average or the Regular Captain rate; only while wishlisted)
    const wished =
      !owned && p.wishlist.some((w) => w.code === item.code)
        ? await this.income.rate(userId)
        : null;
    const rest = ctx.resting.get(item.code);
    const voted = rest
      ? (await this.repo.votedBy(userId)).some(
          (v) => v.itemCode === item.code && v.cycle === rest.round,
        )
      : false;
    // Car Trial #4–#5: Epic+ RG cars on sale, or resting in the Archive
    // (never Limited outside its sale window, Rare, member or owned cars).
    const rentable = isCar && state !== 'owned' && canRent(item, block);
    const daily = isCar
      ? await this.rentals.ofCar(userId, item.code, 'daily')
      : null;
    const paid = isCar
      ? await this.rentals.ofCar(userId, item.code, 'paid')
      : null;
    const rented = paid?.state === 'active' || daily?.state === 'active';
    const td = isCar
      ? await this.testDrives.stateOf(userId, item.code)
      : undefined;
    const history = isCar
      ? await this.repo.paidRentalsOf(userId, item.code)
      : { count: 0, rg: 0 };
    const rentCfg = isCar ? await this.store.rentals() : null;

    if (state !== 'owned') {
      await Promise.all([
        this.repo.addView(userId, item.code, ctx.now),
        this.repo.incStat(item.code, 'itemViews', 1),
      ]).catch(() => undefined);
      const rg = priceOf(item, 'RG', ctx.deals.get(item.code) ?? null);
      this.analytics.emit({
        name: 'item_view',
        userId,
        params: {
          item_id: item.code,
          category: item.type ?? '',
          rarity: item.rarity ?? '',
          price: rg?.price ?? item.priceRc ?? 0,
          currency: rg ? 'RG' : 'RC',
          surface: surface ?? '',
          pedestal: surface === 'pedestal',
        },
      });
    }
    return {
      data: {
        serverTime: ctx.now.toISOString(),
        state,
        card: this.card(
          ctx,
          p,
          item,
          isCar
            ? this.catalogTag(ctx, p, item)
            : this.soukTag(ctx, item, false),
        ),
        description: item.description,
        kit: isCar ? kitOf(item) : [],
        balances: { rc: p.rc, rg: p.rg },
        /** ECO-05 (M22): the wishbox progress, only while the item is on the Wishlist. */
        wish: wished
          ? {
              ...wishEta(
                item.priceRc,
                p.rc,
                wished.per_day,
                state === 'resting',
              ),
              income: wished,
            }
          : null,
        testDrive: isCar
          ? this.testDrive(ctx, item, rented ? 'rented' : state, td)
          : null,
        rent: isCar
          ? {
              eligible: rentable,
              available: rentable,
              /** RG per term (admin `store.rentals.prices`; never discounted). */
              prices: rentCfg ? rentPrices(rentCfg, item) : null,
              /** STO-05b: the paid rental running now (else the last one). */
              rental: paid,
              /** Car Trial #10: this Captain's paid rentals of the car so far. */
              history,
              /**
               * STO-08 before paying for the 3rd rental: 'Rented 3× for … RG'.
               * Once per car (BF18, Car Trial #10): off once it was shown.
               */
              nudge: history.count === 2 && !p.rentNudged.has(item.code),
            }
          : null,
        dailyRental: daily,
        archive: rest ? { voted, restedAt: rest.restedAt.toISOString() } : null,
        interior: isCar,
      },
    };
  }

  // ------------------------------------------------------------ wishlist

  /**
   * ECO-04a Wishlist (M22): each card with its server-computed progress
   * (`wish`), soonest first, plus the income the days use and the balance.
   */
  async wishlist(userId: string) {
    const ctx = await this.playerContext(userId);
    const [p, rate] = await Promise.all([
      this.player(userId),
      this.income.rate(userId),
    ]);
    const resting = new Set(ctx.resting.keys());
    const rows = p.wishlist
      .map((w) => ({ w, i: storeItem(w.code) }))
      .filter(
        (r): r is { w: { code: string; at: Date }; i: CatalogItem } =>
          Boolean(r.i) && !p.owned.has(r.i!.code),
      )
      .map(({ w, i }) => {
        const card = this.card(ctx, p, i, null);
        const block = saleBlock(
          i.code,
          ctx.rel,
          ctx.now,
          resting,
          ctx.redropCodes,
        );
        const wish = wishEta(
          card.priceRc,
          p.rc,
          rate.per_day,
          block === 'RESTING' || block === 'LIMITED_ENDED',
        );
        return { card: { ...card, wish }, wish, at: w.at };
      })
      .sort(soonestFirst);
    return {
      data: rows.map((r) => r.card),
      income: rate,
      balance: { rc: p.rc },
    };
  }

  async setWish(userId: string, code: string, on: boolean) {
    const item = this.item(code);
    // BF53 TC-476: the Wishlist tracks Royal Coins items only (Tycoon #9, ECO-05d)
    if (on && !canWish(item.priceRc))
      throw new BadRequestException({
        code: 'WISHLIST_RC_ONLY',
        message: `${item.code} costs Royal Gold only; the Wishlist tracks items priced in Royal Coins`,
      });
    const ctx = await this.playerContext(userId);
    const changed = on
      ? await this.repo.addWish(userId, item.code, ctx.now)
      : await this.repo.removeWish(userId, item.code);
    if (changed) {
      await this.repo
        .incStat(item.code, 'wishlists', on ? 1 : -1)
        .catch(() => undefined);
      const eta = on ? await this.etaDays(userId, item.priceRc) : 0;
      this.analytics.emit({
        name: 'wishlist_add',
        userId,
        params: {
          item_id: item.code,
          action: on ? 'add' : 'remove',
          price: item.priceRg ?? item.priceRc ?? 0,
          eta_days: eta,
        },
      });
    }
    return { data: { itemCode: item.code, wishlisted: on, changed } };
  }

  /** EV wishlist_add `eta_days` at the Captain's ECO-04 rate (0 = affordable or RG only). */
  private async etaDays(userId: string, priceRc: number | null) {
    if (priceRc === null) return 0;
    const [bal, rate] = await Promise.all([
      this.wallet.getBalances(userId),
      this.income.rate(userId),
    ]);
    return (
      wishEta(priceRc, bal.data.totalRc, rate.per_day, false).eta_days ?? 0
    );
  }

  // --------------------------------------------------------------- admin

  /** Live-ops view (ADM-11 / 12 / 13 data, Friday retro): slots, deals, coverage. */
  async adminState() {
    const ctx = await this.store.context();
    const slots = await this.store.slots(ctx);
    const s = ctx.cfg.surfacing;
    const due = (c: string) => {
      const at = this.store.stat(ctx, c).lastSharedAt;
      return at
        ? Math.floor((ctx.now.getTime() - at.getTime()) / DAY_MS)
        : null;
    };
    const active = [...ctx.carPool, ...ctx.soukPool];
    const coverageAlarm = active
      .filter((i) => {
        const d = due(i.code);
        return d === null || d >= s.guarantee_days;
      })
      .map((i) => ({ itemCode: i.code, daysSinceShared: due(i.code) }));
    const rested = new Set(
      (
        await this.repo.slotsSince(
          'pedestals',
          new Date(ctx.weekStart.getTime() - s.curated_rest_weeks * 7 * DAY_MS),
        )
      )
        .filter((r) => r.period !== ctx.weekStart.toISOString())
        .flatMap((r) => r.shared),
    );
    return {
      data: {
        now: ctx.now.toISOString(),
        drop: ctx.drop
          ? { ...ctx.drop.drop, endsAt: ctx.drop.endsAt.toISOString() }
          : null,
        nextDrop: ctx.next,
        redrop: ctx.redrop
          ? { ...ctx.redrop.redrop, endsAt: ctx.redrop.endsAt.toISOString() }
          : null,
        /** BF18 · Store Design #13: the next 3rd-Thursday slot a Re-Drop must use (ADM). */
        nextRedropSlot: nextRedropSlot(
          ctx.now,
          ctx.cfg.drop_weekday,
          ctx.cfg.drop_hour_gst,
        ).toISOString(),
        pools: {
          cars: ctx.carPool.length,
          carCap: s.car_pool_cap,
          accessories: ctx.soukPool.length,
          accessoryCap: s.accessory_pool_cap,
          stickers: ctx.stickerPool.length,
        },
        slots: {
          pedestals: slots.pedestals,
          strip: slots.strip,
          souk: slots.souk,
          spotlight: slots.spotlight.slice(0, 3),
        },
        dailyDeal: ctx.dailyDeal
          ? {
              itemCode: ctx.dailyDeal.code,
              pct: ctx.dailyDeal.deal.pct,
              endsAt: ctx.dailyDeal.deal.endsAt.toISOString(),
            }
          : null,
        sale: ctx.sale,
        curatedProposals: curatedProposals(
          ctx.carPool,
          (c) => this.store.stat(ctx, c),
          rested,
        ),
        coverageAlarm,
        resting: [...ctx.resting.entries()].map(([code, r]) => ({
          itemCode: code,
          restedAt: r.restedAt.toISOString(),
          limited: r.limitedRest,
        })),
      },
    };
  }

  /** Rest candidates for the Friday retro (Surfacing #18–20). */
  async adminRestCandidates() {
    const ctx = await this.store.context();
    const s = ctx.cfg.surfacing;
    const last = Array.from(
      { length: s.rest_cycles },
      (_, i) => ctx.cycle - 1 - i,
    ).filter((c) => c >= 0);
    const scores = await this.repo.cycleScores(last);
    const protectedCodes = new Set(
      [...ctx.carPool, ...ctx.soukPool]
        .filter((i) => restProtection(ctx, i.code, i) !== null)
        .map((i) => i.code),
    );
    return {
      data: {
        cycle: ctx.cycle,
        candidates: restCandidates(
          [...ctx.carPool, ...ctx.soukPool],
          scores,
          protectedCodes,
          s,
        ),
      },
    };
  }

  /** Re-Drop candidates: most votes among items resting 60+ days (Surfacing #24). */
  async adminRedropCandidates() {
    const ctx = await this.store.context();
    const minRest = ctx.cfg.surfacing.rest_min_days * DAY_MS;
    const ready = [...ctx.resting.entries()].filter(
      ([, r]) => ctx.now.getTime() - r.restedAt.getTime() >= minRest,
    );
    const counts = await this.repo.voteCounts(
      new Map(ready.map(([c, r]) => [c, r.round])),
    );
    return {
      data: ready
        .map(([code, r]) => ({
          itemCode: code,
          votes: counts.get(code) ?? 0,
          restedAt: r.restedAt.toISOString(),
        }))
        .sort((a, b) => b.votes - a.votes),
    };
  }

  /** Friday retro: rest approved items (they leave the pool; buy button gone). */
  async adminRest(codes: string[], actorId: string) {
    const ctx = await this.store.context();
    const bad = codes.filter((c) => !storeItem(c));
    if (bad.length)
      throw new ForbiddenException({
        code: 'NOT_FOR_SALE',
        message: `Not store items: ${bad.join(', ')}`,
      });
    // BF68 item 12 (Surfacing #20): the same protection the retro board shows. One
    // protected item refuses the whole call; nothing is rested.
    const held = protectedAmong(ctx, codes, storeItem);
    if (held.length)
      throw new ConflictException({
        code: 'STORE_REST_PROTECTED',
        message: `Not rested: ${held
          .map((h) => `${h.code} is ${REST_PROTECTION_TEXT[h.reason]}`)
          .join('; ')}. Nothing was rested.`,
        items: held,
      });
    const n = await this.repo.rest(codes, ctx.now, actorId);
    return { data: { rested: n } };
  }
}
