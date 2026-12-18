import {
  BadRequestException,
  Injectable,
  Logger,
  type OnModuleInit,
} from '@nestjs/common';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import type { CatalogItem } from '../../catalog/catalog.data';
import { RemoteConfigService } from '../../config/config.service';
import {
  RENTALS_DEFAULTS,
  type StoreConfig,
} from '../../config/keys/store.schema';
import {
  StoreFrontRepository,
  type StoreSlotRow,
} from '../repositories/store-front.repository';
import { StoreArchiveStatus } from '../schemas/store-front.schema';
import {
  DAY_MS,
  currentDrop,
  currentRedrop,
  nextDrop,
  nextRedrop,
  redropNoticeFrom,
  redropScheduleIssues,
  weekStartGst,
  SOFT_LAUNCH_AT,
  type DropDef,
  type DropState,
  type RedropDef,
} from './store-calendar';
import {
  liveSaleItems,
  pickDailyDeal,
  staticallyDiscountable,
  type Deal,
  type DealContext,
} from './discount';
import {
  STORE_ITEMS,
  daysSinceRelease,
  groupOf,
  limitedResting,
  releaseIndex,
  saleBlock,
  storeItem,
  type ReleaseIndex,
} from './store-items';
import {
  EMPTY_STAT,
  featuredStrip,
  fillOrder,
  interestScore,
  pedestals,
  soukShared,
  spotlightOrder,
  type ItemStat,
  type PedestalSlot,
  type SpotlightTag,
} from './surfacing';
import { StoreClock, devSalePct } from './store-clock';
import {
  asSold,
  earnedCodes,
  earnedDealIssues,
  earnedOverlay,
  type EarnedOverlay,
} from './earned-editions';

/**
 * A saved slot row without the codes the store no longer sells (e.g. an item
 * taken off sale): `shared` keeps its size, refilled from `backfill` in order.
 */
export function keepSold(
  shared: readonly string[],
  backfill: readonly string[],
): { shared: string[]; backfill: string[] } {
  const sold = (c: string) => Boolean(storeItem(c));
  const keep = shared.filter(sold);
  const rest = backfill.filter((c) => sold(c) && !keep.includes(c));
  while (keep.length < shared.length && rest.length) keep.push(rest.shift()!);
  return { shared: keep, backfill: rest };
}

/** Fallback strip / cycle epoch before any drop is configured (launch Drop 01, Store Design #21). */
const FALLBACK_EPOCH = Date.parse(SOFT_LAUNCH_AT);
const CYCLE_DAYS = 21;

/**
 * Everything shared about the store at one instant: calendar, pools,
 * resting items, deals and the shared slot assignments. Built per request
 * (config is cached; the item stats are one small collection).
 */
export interface StoreContext {
  now: Date;
  cfg: StoreConfig;
  rel: ReleaseIndex;
  drop: DropState | null;
  next: DropDef | null;
  redrop: { redrop: RedropDef; endsAt: Date } | null;
  nextRedrop: RedropDef | null;
  /** Archive rows resting (incl. Limited items past their window). */
  resting: Map<string, { restedAt: Date; round: number; limitedRest: boolean }>;
  /** Live Re-Drop week items and the featured-week car (sellable even if Limited). */
  redropCodes: Set<string>;
  /** BF80: the car of an earlier-car week (full price, no deal that week). */
  featuredCodes: Set<string>;
  /** Returned items within `redrop_due_days`: BACK tag, due first. */
  returned: Set<string>;
  stats: Map<string, ItemStat>;
  carPool: CatalogItem[];
  soukPool: CatalogItem[];
  stickerPool: CatalogItem[];
  /** M21 · live-ops Earned Editions (`earned_editions`): RC only, never discounted. */
  earned: EarnedOverlay;
  deals: Map<string, Deal>;
  sale: { id: string; name: string; endsAt: Date; codes: string[] } | null;
  dailyDeal: { code: string; deal: Deal } | null;
  dayKey: string;
  dayStart: Date;
  nextDayAt: Date;
  weekStart: Date;
  weekEnd: Date;
  cycle: number;
}

export interface SharedSlots {
  pedestals: { slot: PedestalSlot; code: string }[];
  /** `endsAt`: the 3-day block's end (STO-04 "Refreshes in"). */
  strip: { shared: string[]; backfill: string[]; period: string; endsAt: Date };
  souk: { shared: string[]; backfill: string[] };
  spotlight: { code: string; tag: SpotlightTag }[];
  /** Cars by interest (owned pedestal backfill, Top picks fallback). */
  carRank: string[];
}

@Injectable()
export class StoreContextService implements OnModuleInit {
  private readonly logger = new Logger(StoreContextService.name);

  constructor(
    private readonly repo: StoreFrontRepository,
    private readonly config: RemoteConfigService,
    private readonly clock: StoreClock,
  ) {}

  onModuleInit(): void {
    // BF10 (Kanak M21 #9): a Daily Deal / Seasonal Sale pick can't be an Earned
    // Edition (RC only, never discounted); the store schema can't see the roster.
    this.config.registerGuard('store', async (next, current, at) => {
      const earned = earnedCodes(await this.config.get('earned_editions'));
      const issues = [
        ...earnedDealIssues(next, earned, this.clock.dayKey(at), at),
        // BF18 · Store Design #13: a new or moved Re-Drop opens on the 3rd Thursday
        ...redropScheduleIssues(next, current),
      ];
      if (issues.length > 0) {
        throw new BadRequestException({
          message: 'Invalid payload for config "store"',
          code: 'CONFIG_INVALID',
          issues,
        });
      }
    });
  }

  /** Live-ops bundle switch (`store.bundles_enabled`; paused for launch, Discount Engine #5). */
  async bundlesEnabled(): Promise<boolean> {
    const cfg = await this.config.get('store');
    return cfg.bundles_enabled === true;
  }

  /** G07: Test Drive budget, rental prices, NT-015 lead time (GDD defaults when unset). */
  async rentals(): Promise<StoreConfig['rentals']> {
    const cfg = await this.config.get('store');
    return cfg.rentals ?? RENTALS_DEFAULTS;
  }

  stat(ctx: StoreContext, code: string): ItemStat {
    return ctx.stats.get(code) ?? EMPTY_STAT;
  }

  /**
   * `arm` (BF26 EX-011): one Captain's switchback drop times and weekly
   * opening hour; everything below reads them like the live config.
   */
  async context(arm?: {
    drops: StoreConfig['drops'];
    dropHourGst: number;
  }): Promise<StoreContext> {
    const now = this.clock.now();
    const liveCfg = await this.config.get('store');
    const cfg = arm
      ? { ...liveCfg, drops: arm.drops, drop_hour_gst: arm.dropHourGst }
      : liveCfg;
    // BF25: a row scheduled for later (`golive_at`) is not live yet.
    const earned = earnedOverlay(await this.config.get('earned_editions'), now);
    const rel = releaseIndex(cfg.drops);
    await this.applyRedrops(cfg.redrops, now, rel, cfg.surfacing.rest_min_days);

    const redrop = currentRedrop(cfg.redrops, now);
    const drop = currentDrop(
      cfg.drops,
      now,
      cfg.drop_weekday,
      cfg.drop_hour_gst,
    );
    // BF80 · Discount #4: the earlier car of a featured week is sold at full price.
    const featuredCodes = new Set(drop?.drop.featured ? drop.drop.cars : []);
    // Items sellable this week even if resting / Limited past the window: the
    // Re-Drop items and the earlier car of a featured week (no rest needed,
    // Store Design #9 / #13).
    const redropCodes = new Set([
      ...(redrop?.redrop.items ?? []),
      ...featuredCodes,
    ]);
    const rows = await this.repo.archiveRows();
    const resting = new Map<
      string,
      { restedAt: Date; round: number; limitedRest: boolean }
    >();
    const returned = new Set<string>();
    const dueMs = cfg.surfacing.redrop_due_days * DAY_MS;
    const rounds = new Map(rows.map((r) => [r.itemCode, r.cycle]));
    for (const r of rows) {
      if (r.status === StoreArchiveStatus.RESTING) {
        resting.set(r.itemCode, {
          restedAt: new Date(r.restedAt),
          round: r.cycle,
          limitedRest: false,
        });
      } else if (
        r.returnedAt &&
        now.getTime() - new Date(r.returnedAt).getTime() < dueMs
      ) {
        returned.add(r.itemCode);
      }
    }
    const lastReturn = new Map(
      rows
        .filter((r) => r.returnedAt)
        .map((r) => [r.itemCode, new Date(r.returnedAt!)] as const),
    );
    for (const l of limitedResting(rel, now, redropCodes, lastReturn)) {
      if (!resting.has(l.code)) {
        resting.set(l.code, {
          restedAt: l.restedAt,
          round: rounds.get(l.code) ?? 0,
          limitedRest: true,
        });
      }
    }
    const restingSet = new Set(resting.keys());
    const sellable = (i: CatalogItem) =>
      saleBlock(i.code, rel, now, restingSet, redropCodes) === null;
    const carPool = STORE_ITEMS.filter(
      (i) => groupOf(i) === 'car' && sellable(i),
    );
    const soukPool = STORE_ITEMS.filter(
      (i) =>
        (groupOf(i) === 'accessories' || groupOf(i) === 'identity') &&
        sellable(i),
    ).map((i) => asSold(earned, i));
    const stickerPool = STORE_ITEMS.filter(
      (i) => groupOf(i) === 'sticker' && sellable(i),
    );

    const statRows = await this.repo.statsFor();
    const stats = new Map<string, ItemStat>(
      statRows.map((s) => [
        s.itemCode,
        {
          lastSharedAt: s.lastSharedAt ? new Date(s.lastSharedAt) : null,
          views: s.views ?? 0,
          purchases: s.purchases ?? 0,
          wishlists: s.wishlists ?? 0,
          testDrives: s.testDrives ?? 0,
          itemViews: s.itemViews ?? 0,
        },
      ]),
    );
    const lastDeal = new Map(
      statRows.map((s) => [
        s.itemCode,
        {
          end: s.lastDealEnd ? new Date(s.lastDealEnd) : null,
          id: s.lastDealId ?? null,
        },
      ]),
    );

    const dayStart = this.clock.startOfDay(now);
    const launch = rel.launch?.getTime() ?? FALLBACK_EPOCH;
    const weekStart = weekStartGst(now, cfg.drop_weekday, cfg.drop_hour_gst);
    const ctx: StoreContext = {
      now,
      cfg,
      rel,
      drop,
      next: nextDrop(cfg.drops, now),
      redrop,
      nextRedrop: nextRedrop(cfg.redrops, now),
      resting,
      redropCodes,
      featuredCodes,
      returned,
      stats,
      carPool,
      soukPool,
      stickerPool,
      earned,
      deals: new Map(),
      sale: null,
      dailyDeal: null,
      dayKey: this.clock.dayKey(now),
      dayStart,
      nextDayAt: this.clock.startOfNextDay(now),
      weekStart,
      weekEnd: new Date(weekStart.getTime() + 7 * DAY_MS),
      cycle: Math.max(
        0,
        Math.floor((now.getTime() - launch) / (CYCLE_DAYS * DAY_MS)),
      ),
    };

    const dealCtx = (
      item: CatalogItem,
    ): DealContext & { lastDealId: string | null } => ({
      daysSinceDrop: daysSinceRelease(rel, item.code, now),
      inPool: sellable(item),
      lastDealEnd: lastDeal.get(item.code)?.end ?? null,
      lastDealId: lastDeal.get(item.code)?.id ?? null,
      returned:
        returned.has(item.code) ||
        redropCodes.has(item.code) ||
        featuredCodes.has(item.code),
    });
    // Discount #4: a Re-Drop item is never discounted, even by a deal row
    // written before it returned. Nor is an Earned Edition (#5), even one
    // listed after its deal row was written.
    const fullPrice = (code: string) =>
      returned.has(code) ||
      redropCodes.has(code) ||
      featuredCodes.has(code) ||
      earned.has(code);
    const rgCatalog = [...carPool, ...soukPool, ...stickerPool].filter(
      (i) => i.priceRg !== null,
    ).length;

    // Seasonal Sale (DSC-005): fixed once per sale (first read during it).
    const live = cfg.sales.find(
      (s) =>
        Date.parse(s.starts_at) <= now.getTime() &&
        now.getTime() < Date.parse(s.ends_at),
    );
    if (live) {
      const row = await this.ensureSlot(
        'sale',
        live.id,
        new Date(live.starts_at),
        () => {
          const { kept, dropped } = liveSaleItems(
            live.items
              .map((r) => ({ item: storeItem(r.item)!, pct: r.pct }))
              .filter((r) => Boolean(r.item)),
            live.id,
            dealCtx,
            rgCatalog,
            now,
          );
          if (dropped.length) {
            this.logger.warn(
              `Sale ${live.id}: left out ${dropped.map((d) => `${d.code} (${d.why})`).join(', ')}`,
            );
          }
          return {
            shared: kept.map((k) => k.item.code),
            backfill: [],
            meta: {
              pct: Object.fromEntries(kept.map((k) => [k.item.code, k.pct])),
            },
          };
        },
        (created) =>
          Promise.all(
            created.shared.map((c) =>
              this.repo.markDeal(c, live.id, new Date(live.ends_at)),
            ),
          ).then(() => undefined),
      );
      const pct = (row.meta?.pct ?? {}) as Record<string, number>;
      const endsAt = new Date(live.ends_at);
      for (const code of row.shared) {
        if (fullPrice(code)) continue;
        ctx.deals.set(code, {
          id: live.id,
          instrument: 'seasonal_sale',
          pct: pct[code] ?? 25,
          startsAt: new Date(live.starts_at),
          endsAt,
        });
      }
      ctx.sale = {
        id: live.id,
        name: live.name,
        endsAt,
        codes: row.shared.filter((c) => !earned.has(c)),
      };
    } else {
      const pct = devSalePct();
      if (pct !== null) {
        const endsAt = new Date(dayStart.getTime() + 3 * DAY_MS);
        const { kept } = liveSaleItems(
          soukPool
            .filter((i) => i.priceRg !== null)
            .slice(0, 16)
            .map((item) => ({ item, pct })),
          'DEV-SALE',
          dealCtx,
          rgCatalog,
          now,
        );
        const codes = kept
          .map((k) => k.item.code)
          .filter((c) => !fullPrice(c))
          .slice(0, 8);
        for (const code of codes) {
          ctx.deals.set(code, {
            id: 'DEV-SALE',
            instrument: 'seasonal_sale',
            pct,
            startsAt: dayStart,
            endsAt,
          });
        }
        if (codes.length) {
          ctx.sale = { id: 'DEV-SALE', name: 'Dev Sale', endsAt, codes };
        }
      }
    }

    // Daily Deal (DSC-001): one per Riyadh day, shared.
    if (cfg.daily_deal.enabled) {
      const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
      const row = await this.ensureSlot(
        'deal',
        ctx.dayKey,
        dayStart,
        async () => {
          const recentDeals = await this.repo.slotsSince('deal', weekAgo);
          const carDealThisWeek = recentDeals.some((r) =>
            r.shared.some((c) => storeItem(c)?.type === AssetType.CAR_SKIN),
          );
          // Stickers are not in the Souk (Store Design #24): never the Daily Deal.
          const candidates = fillOrder(
            [...soukPool, ...carPool].filter(staticallyDiscountable),
            (c) => this.stat(ctx, c),
            returned,
            cfg.surfacing.due_days,
            now,
          );
          const override =
            cfg.daily_deal.overrides.find((o) => o.day === ctx.dayKey) ?? null;
          const pick = pickDailyDeal({
            day: ctx.dayKey,
            dayStart,
            dayEnd: ctx.nextDayAt,
            depthPct: cfg.daily_deal.depth_pct,
            candidates,
            ctx: dealCtx,
            carDealThisWeek,
            onSale: new Set(ctx.deals.keys()),
            shareWithOneMore:
              rgCatalog > 0 ? (ctx.deals.size + 1) / rgCatalog : 1,
            saleLive: Boolean(ctx.sale),
            override,
          });
          return {
            shared: pick ? [pick.item.code] : [],
            backfill: [],
            meta: { pct: pick?.deal.pct ?? null },
          };
        },
        async (created) => {
          if (created.shared[0]) {
            await this.repo.markDeal(
              created.shared[0],
              `DSC-001:${ctx.dayKey}`,
              ctx.nextDayAt,
            );
          }
        },
      );
      const code = row.shared[0];
      if (code && !ctx.deals.has(code) && !fullPrice(code)) {
        const deal: Deal = {
          id: `DSC-001:${ctx.dayKey}`,
          instrument: 'daily_deal',
          pct: Number(row.meta?.pct ?? cfg.daily_deal.depth_pct),
          startsAt: dayStart,
          endsAt: ctx.nextDayAt,
        };
        ctx.deals.set(code, deal);
        ctx.dailyDeal = { code, deal };
      }
    }
    return ctx;
  }

  /** The shared assignments for this instant (written once per period). */
  async slots(ctx: StoreContext): Promise<SharedSlots> {
    const cfg = ctx.cfg;
    const s = cfg.surfacing;
    const stat = (c: string) => this.stat(ctx, c);
    const carRank = [...ctx.carPool]
      .sort(
        (a, b) =>
          interestScore(stat(b.code)) - interestScore(stat(a.code)) ||
          STORE_ITEMS.indexOf(a) - STORE_ITEMS.indexOf(b),
      )
      .map((i) => i.code);

    // Pedestals: per drop week.
    const weekKey = ctx.weekStart.toISOString();
    const ped = await this.ensureSlot(
      'pedestals',
      weekKey,
      ctx.weekStart,
      async () => {
        const pick = cfg.pedestals.find(
          (p) => Date.parse(p.week_of) === ctx.weekStart.getTime(),
        );
        let mirage = pick?.mirage ?? null;
        if (!pick) {
          const grab = await this.config.get('club_car_grab').catch(() => null);
          mirage =
            grab?.car_stack.find((c) =>
              ctx.carPool.some((i) => i.code === c),
            ) ?? null;
        }
        const history = await this.repo.slotsSince(
          'pedestals',
          new Date(
            ctx.weekStart.getTime() -
              Math.max(s.debut_fallback_weeks, s.curated_rest_weeks) *
                7 *
                DAY_MS,
          ),
        );
        const within = (weeks: number) =>
          new Set(
            history
              .filter(
                (h) =>
                  h.period !== weekKey &&
                  new Date(h.startsAt).getTime() >=
                    ctx.weekStart.getTime() - weeks * 7 * DAY_MS,
              )
              .flatMap((h) => h.shared),
          );
        const debut =
          ctx.drop &&
          !ctx.drop.drop.featured && // BF80: an earlier car takes no Debut pedestal
          ctx.drop.opensAt.getTime() === ctx.weekStart.getTime()
            ? ctx.drop.drop.cars[0]
            : null;
        const list = pedestals({
          pool: ctx.carPool,
          stat,
          mirage,
          debut,
          curated: pick?.curated ?? [],
          onPedestalWithin: within,
          returnedCars: [...ctx.returned].filter(
            (c) => storeItem(c)?.type === AssetType.CAR_SKIN,
          ),
          cfg: s,
        });
        return {
          shared: list.map((p) => p.code),
          backfill: [],
          meta: { slots: list.map((p) => p.slot) },
        };
      },
    );
    const pedSlots = (ped.meta?.slots ?? []) as PedestalSlot[];

    // Featured strip: per 3-day block, only from 9 active cars.
    const epoch = ctx.rel.launch?.getTime() ?? FALLBACK_EPOCH;
    const epochDay = new Date(epoch);
    const blockMs = s.strip_refresh_days * DAY_MS;
    const idx = Math.floor(
      (ctx.dayStart.getTime() - new Date(epochDay).getTime()) / blockMs,
    );
    const stripPeriod = `S${idx}`;
    const stripStart = new Date(epoch + idx * blockMs);
    // The block flips on the first Riyadh day start at or after its nominal end.
    const stripDays = Math.ceil(
      (epoch + (idx + 1) * blockMs - ctx.dayStart.getTime()) / DAY_MS,
    );
    const stripEndsAt = new Date(
      ctx.dayStart.getTime() + Math.max(1, stripDays) * DAY_MS,
    );
    const strip = await this.ensureSlot(
      'strip',
      stripPeriod,
      stripStart,
      async () => {
        const recent = new Set(
          (
            await this.repo.slotsSince(
              'strip',
              new Date(ctx.now.getTime() - s.strip_no_repeat_days * DAY_MS),
            )
          )
            .filter((r) => r.period !== stripPeriod)
            .flatMap((r) => r.shared),
        );
        return featuredStrip(
          ctx.carPool,
          stat,
          recent,
          ctx.returned,
          s,
          ctx.now,
        );
      },
    );

    // Souk shared (incl. the Daily Deal): per Riyadh day.
    const souk = await this.ensureSlot(
      'souk',
      ctx.dayKey,
      ctx.dayStart,
      async () => {
        const recent = new Set(
          (
            await this.repo.slotsSince(
              'souk',
              new Date(ctx.dayStart.getTime() - s.souk_no_repeat_days * DAY_MS),
            )
          )
            .filter((r) => r.period !== ctx.dayKey)
            .flatMap((r) => r.shared),
        );
        const deal = ctx.dailyDeal
          ? (storeItem(ctx.dailyDeal.code) ?? null)
          : null;
        return soukShared(
          ctx.soukPool,
          stat,
          recent,
          ctx.returned,
          deal,
          s,
          ctx.now,
        );
      },
    );

    // Spotlight: per Riyadh day (the full order, for owned backfill).
    const spot = await this.ensureSlot(
      'spotlight',
      ctx.dayKey,
      ctx.dayStart,
      () => {
        const debutAccessories =
          ctx.drop && ctx.drop.opensAt.getTime() === ctx.weekStart.getTime()
            ? ctx.drop.drop.accessories
            : [];
        const order = spotlightOrder({
          pool: ctx.soukPool,
          stat,
          debutAccessories,
          returnedAccessories: [...ctx.redropCodes].filter(
            (c) => storeItem(c)?.type !== AssetType.CAR_SKIN,
          ),
          earnedEditions: ctx.soukPool
            .filter((i) => i.earnedEdition)
            .map((i) => i.code),
          eventItems: [],
        });
        return {
          shared: order.slice(0, 1).map((o) => o.code),
          backfill: order.slice(1, 13).map((o) => o.code),
          meta: {
            tags: Object.fromEntries(
              order.slice(0, 13).map((o) => [o.code, o.tag]),
            ),
          },
        };
      },
    );
    const tags = (spot.meta?.tags ?? {}) as Record<string, SpotlightTag>;

    // A period row written before an item left the store still names it:
    // drop such codes and keep the shelf's size from its backfill.
    const stripRow = keepSold(strip.shared, strip.backfill);
    const soukRow = keepSold(souk.shared, souk.backfill);
    return {
      pedestals: ped.shared
        .map((code, i) => ({ slot: pedSlots[i] ?? 'curated', code }))
        .filter((p) => storeItem(p.code)),
      strip: {
        shared: stripRow.shared,
        backfill: stripRow.backfill,
        period: stripPeriod,
        endsAt: stripEndsAt,
      },
      souk: soukRow,
      spotlight: [...spot.shared, ...spot.backfill]
        .filter((code) => storeItem(code))
        .map((code) => ({
          code,
          tag: tags[code] ?? 'TOP_SELLER',
        })),
      carRank,
    };
  }

  /**
   * The period's shared row: read, or built once and written (the shared
   * assignment counts toward the 21-day guarantee).
   */
  async ensureSlot(
    slot: string,
    period: string,
    startsAt: Date,
    build: () =>
      | Promise<{
          shared: string[];
          backfill: string[];
          meta?: Record<string, unknown>;
        }>
      | {
          shared: string[];
          backfill: string[];
          meta?: Record<string, unknown>;
        },
    onCreate?: (row: StoreSlotRow) => Promise<void>,
  ): Promise<StoreSlotRow> {
    const found = await this.repo.findSlot(slot, period);
    if (found) return found;
    const built = await build();
    const { row, created } = await this.repo.insertSlot({
      slot,
      period,
      shared: built.shared,
      backfill: built.backfill,
      meta: built.meta ?? {},
      startsAt,
    });
    if (created && ['pedestals', 'strip', 'souk'].includes(slot)) {
      await this.repo.markShared(row.shared, startsAt);
    }
    if (created && onCreate) await onCreate(row);
    return row;
  }

  /**
   * The items of a Re-Drop that really return at its time: listed items that
   * have rested `restMinDays`+ by then (Surfacing #21, #24), with the vote
   * round each was voted in.
   */
  private async returningItems(
    r: RedropDef,
    rel: ReleaseIndex,
    restMinDays: number,
  ): Promise<{
    items: string[];
    skipped: string[];
    rounds: Map<string, number>;
  }> {
    const rows = await this.repo.archiveRows();
    const rounds = new Map(rows.map((x) => [x.itemCode, x.cycle]));
    const at = new Date(r.at);
    const lastReturn = new Map(
      rows
        .filter((x) => x.returnedAt)
        .map((x) => [x.itemCode, new Date(x.returnedAt!)] as const),
    );
    const limited = new Map(
      limitedResting(rel, at, new Set(), lastReturn).map((l) => [
        l.code,
        l.restedAt,
      ]),
    );
    const restedSince = (code: string): Date | null => {
      const row = rows.find(
        (x) => x.itemCode === code && x.status === StoreArchiveStatus.RESTING,
      );
      return row ? new Date(row.restedAt) : (limited.get(code) ?? null);
    };
    const items = r.items.filter((code) => {
      const since = restedSince(code);
      return (
        since !== null && at.getTime() - since.getTime() >= restMinDays * DAY_MS
      );
    });
    return {
      items,
      skipped: r.items.filter((c) => !items.includes(c)),
      rounds,
    };
  }

  /**
   * BF18 · NT-013 (Notifications Copy 2026-11-26): planned Re-Drops whose
   * week has started and that open later, not yet announced, with each
   * returning item and the Captains who voted for it in its current round
   * (EV-030 voters). The caller sends, then calls `markRedropNoticed`.
   */
  async redropNoticesDue(): Promise<
    { redrop: RedropDef; items: { code: string; voters: string[] }[] }[]
  > {
    const now = this.clock.now();
    const cfg = await this.config.get('store');
    const due = cfg.redrops.filter(
      (r) =>
        redropNoticeFrom(r).getTime() <= now.getTime() &&
        now.getTime() < Date.parse(r.at),
    );
    if (!due.length) return [];
    const rel = releaseIndex(cfg.drops);
    const out: {
      redrop: RedropDef;
      items: { code: string; voters: string[] }[];
    }[] = [];
    for (const r of due) {
      if (await this.repo.findSlot('redrop_notice', r.id)) continue;
      const { items, rounds } = await this.returningItems(
        r,
        rel,
        cfg.surfacing.rest_min_days,
      );
      const list: { code: string; voters: string[] }[] = [];
      for (const code of items) {
        list.push({
          code,
          voters: await this.repo.votersOf(code, rounds.get(code) ?? 0),
        });
      }
      out.push({ redrop: r, items: list });
    }
    return out;
  }

  /** NT-013 went out for this Re-Drop (once; a parallel sweep's row wins). */
  async markRedropNoticed(
    r: RedropDef,
    sent: Record<string, number>,
  ): Promise<void> {
    await this.repo.insertSlot({
      slot: 'redrop_notice',
      period: r.id,
      shared: Object.keys(sent),
      backfill: [],
      meta: { name: r.name, sent },
      startsAt: new Date(r.at),
    });
  }

  /**
   * Re-Drops whose time has come: the items return at full price and their
   * votes reset (Surfacing #26), once per Re-Drop. The voters are kept on the
   * Re-Drop row; NT-013 went out in the Re-Drop week (`redropNoticesDue`).
   */
  private async applyRedrops(
    redrops: readonly RedropDef[],
    now: Date,
    rel: ReleaseIndex,
    restMinDays: number,
  ): Promise<void> {
    for (const r of redrops) {
      if (Date.parse(r.at) > now.getTime()) continue;
      if (await this.repo.findSlot('redrop', r.id)) continue;
      const at = new Date(r.at);
      const { items, skipped, rounds } = await this.returningItems(
        r,
        rel,
        restMinDays,
      );
      if (skipped.length) {
        this.logger.warn(
          `Re-Drop ${r.id}: left out ${skipped.join(', ')} (not resting ${restMinDays}+ days)`,
        );
      }
      const voters: Record<string, string[]> = {};
      for (const code of items) {
        voters[code] = await this.repo.votersOf(code, rounds.get(code) ?? 0);
      }
      const noticed = Boolean(await this.repo.findSlot('redrop_notice', r.id));
      const { created } = await this.repo.insertSlot({
        slot: 'redrop',
        period: r.id,
        shared: items,
        backfill: [],
        meta: { name: r.name, voters, nt013: noticed ? 'sent' : 'not_sent' },
        startsAt: new Date(r.at),
      });
      if (!created) continue;
      await this.repo.markReturned(items, r.id, at);
      this.logger.log(
        `Re-Drop ${r.id} applied: ${items.join(', ')}; voters kept (${Object.values(voters).flat().length}), NT-013 ${noticed ? 'sent' : 'not sent'}`,
      );
    }
  }
}
