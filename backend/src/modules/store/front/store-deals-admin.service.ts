import { BadRequestException, Injectable } from '@nestjs/common';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import { CATALOG_BY_CODE } from '../../catalog/catalog.data';
import type { StoreConfig } from '../../config/keys/store.schema';
import { StoreFrontRepository } from '../repositories/store-front.repository';
import {
  StoreContextService,
  type StoreContext,
} from './store-context.service';
import { DAY_MS } from './store-calendar';
import { daysSinceRelease, storeItem } from './store-items';
import { MAX_SHARE_DAILY, MAX_SHARE_SALE, salePrice } from './discount';
import type { DealInstrument } from './discount';
import { dealChecks, type DealCheckResult } from './deal-checks';

/** ADM-12 check query (validated in the controller). */
export interface DealCheckQuery {
  item: string;
  instrument: DealInstrument;
  pct: number;
  /** Daily Deal: the Riyadh day `YYYY-MM-DD`. */
  day?: string;
  /** Seasonal Sale: window (ISO) and own id (SAL-##, when it is saved already). */
  startsAt?: string;
  endsAt?: string;
  sale?: string;
  /** Seasonal Sale: the other items in the draft sale (catalog share). */
  others?: number;
}

/** Riyadh is UTC+3 all year (Clock: everything is Asia/Riyadh). */
const riyadhDayStart = (day: string) => new Date(`${day}T00:00:00.000+03:00`);
const riyadhDay = (at: Date) =>
  new Date(at.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

const covers = (s: StoreConfig['sales'][number], at: Date) =>
  Date.parse(s.starts_at) <= at.getTime() &&
  at.getTime() < Date.parse(s.ends_at);

/**
 * ADM-12 Deals and bundles (M26): what is discounted now, and the Discount
 * Engine checks for a proposed Daily Deal override or Seasonal Sale row.
 * Read only; deals are written as `store` drafts (LEAD approval, #32).
 */
@Injectable()
export class StoreDealsAdminService {
  constructor(
    private readonly store: StoreContextService,
    private readonly repo: StoreFrontRepository,
  ) {}

  private rgCatalog(ctx: StoreContext): number {
    return [...ctx.carPool, ...ctx.soukPool, ...ctx.stickerPool].filter(
      (i) => i.priceRg !== null,
    ).length;
  }

  /** "Live now" + the KPI tiles. */
  async overview() {
    const ctx = await this.store.context();
    const rgCatalog = this.rgCatalog(ctx);
    const row = (code: string, pct: number) => {
      const list = CATALOG_BY_CODE.get(code)?.priceRg ?? null;
      return {
        itemCode: code,
        pct,
        listRg: list,
        priceRg: list === null ? null : salePrice(list, pct),
      };
    };
    const next = ctx.cfg.sales
      .filter((s) => Date.parse(s.starts_at) > ctx.now.getTime())
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
    const cap = ctx.sale ? MAX_SHARE_SALE : MAX_SHARE_DAILY;
    return {
      data: {
        now: ctx.now.toISOString(),
        day: ctx.dayKey,
        rgCatalog,
        onDeal: ctx.deals.size,
        sharePct:
          rgCatalog > 0
            ? Math.round((ctx.deals.size / rgCatalog) * 1000) / 10
            : 0,
        shareCapPct: cap * 100,
        dailyDeal: ctx.dailyDeal
          ? {
              ...row(ctx.dailyDeal.code, ctx.dailyDeal.deal.pct),
              endsAt: ctx.dailyDeal.deal.endsAt.toISOString(),
            }
          : null,
        sale: ctx.sale
          ? {
              id: ctx.sale.id,
              name: ctx.sale.name,
              endsAt: ctx.sale.endsAt.toISOString(),
              items: ctx.sale.codes.map((c) =>
                row(c, ctx.deals.get(c)?.pct ?? 0),
              ),
            }
          : null,
        bundlesEnabled: ctx.cfg.bundles_enabled,
        nextSale: next
          ? {
              id: next.id,
              name: next.name,
              startsAt: next.starts_at,
              endsAt: next.ends_at,
              items: next.items.length,
            }
          : null,
      },
    };
  }

  /** The Checks panel for one proposed deal row. */
  async check(q: DealCheckQuery): Promise<{ data: DealCheckResult }> {
    const item = CATALOG_BY_CODE.get(q.item);
    if (!item) {
      throw new BadRequestException({
        code: 'UNKNOWN_ITEM',
        message: `${q.item} is not in the catalog`,
      });
    }
    const ctx = await this.store.context();
    const daily = q.instrument === 'daily_deal';
    const at = daily
      ? riyadhDayStart(q.day ?? ctx.dayKey)
      : new Date(q.startsAt ?? ctx.now.toISOString());
    const end = daily
      ? new Date(at.getTime() + DAY_MS)
      : new Date(q.endsAt ?? at.getTime() + 3 * DAY_MS);
    const code = item.code;
    const dealId = daily ? `DSC-001:${riyadhDay(at)}` : (q.sale ?? 'SAL-NEW');
    const [stat] = await this.repo.statsFor([code]);
    const sold = Boolean(storeItem(code));
    const pools = daily
      ? [...ctx.carPool, ...ctx.soukPool]
      : [...ctx.carPool, ...ctx.soukPool, ...ctx.stickerPool];
    const salesAt = ctx.cfg.sales.filter(
      (s) => covers(s, at) && s.id !== q.sale,
    );

    let otherDeal: string | null = null;
    let othersOnDeal: number;
    let carDealThisWeek = false;
    let slotFixedWith: string | null = null;
    if (daily) {
      otherDeal =
        salesAt.find((s) => s.items.some((r) => r.item === code))?.id ?? null;
      othersOnDeal = new Set(
        salesAt
          .flatMap((s) => s.items.map((r) => r.item))
          .filter((c) => c !== code),
      ).size;
      if (item.type === AssetType.CAR_SKIN) {
        const weekBefore = new Date(at.getTime() - 7 * DAY_MS);
        const isCar = (c: string) =>
          CATALOG_BY_CODE.get(c)?.type === AssetType.CAR_SKIN;
        const slots = await this.repo.slotsSince('deal', weekBefore);
        carDealThisWeek =
          slots.some(
            (r) => r.startsAt.getTime() < at.getTime() && r.shared.some(isCar),
          ) ||
          ctx.cfg.daily_deal.overrides.some((o) => {
            const t = riyadhDayStart(o.day).getTime();
            return (
              t >= weekBefore.getTime() && t < at.getTime() && isCar(o.item)
            );
          });
      }
      if (
        riyadhDay(at) === ctx.dayKey &&
        ctx.dailyDeal &&
        ctx.dailyDeal.code !== code
      ) {
        slotFixedWith = ctx.dailyDeal.code;
      }
    } else {
      const inWindow = (day: string) => {
        const t = riyadhDayStart(day).getTime();
        return t + DAY_MS > at.getTime() && t < end.getTime();
      };
      const override = ctx.cfg.daily_deal.overrides.find(
        (o) => o.item === code && inWindow(o.day),
      );
      const today =
        ctx.dailyDeal?.code === code && inWindow(ctx.dayKey)
          ? ctx.dailyDeal.deal.id
          : null;
      otherDeal =
        (override ? `DSC-001:${override.day}` : null) ??
        today ??
        salesAt.find((s) => s.items.some((r) => r.item === code))?.id ??
        null;
      const own = ctx.cfg.sales.find((s) => s.id === q.sale);
      othersOnDeal =
        q.others ?? (own ? own.items.filter((r) => r.item !== code).length : 0);
    }

    return {
      data: dealChecks({
        item,
        instrument: q.instrument,
        pct: q.pct,
        at,
        inPool: sold && pools.some((i) => i.code === code),
        resting: ctx.resting.has(code),
        returned:
          ctx.returned.has(code) ||
          ctx.redropCodes.has(code) ||
          ctx.featuredCodes.has(code),
        earnedEdition: Boolean(item.earnedEdition) || ctx.earned.has(code),
        daysSinceDrop: daysSinceRelease(ctx.rel, code, at),
        lastDealEnd: stat?.lastDealEnd ? new Date(stat.lastDealEnd) : null,
        lastDealId: stat?.lastDealId ?? null,
        dealId,
        otherDeal,
        othersOnDeal,
        rgCatalog: this.rgCatalog(ctx),
        saleLive: daily && salesAt.length > 0,
        carDealThisWeek,
        slotFixedWith,
      }),
    };
  }
}
