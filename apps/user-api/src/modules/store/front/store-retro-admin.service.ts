import { Injectable } from '@nestjs/common';
import { CATALOG_BY_CODE } from '../../catalog/catalog.data';
import { StoreFrontRepository } from '../repositories/store-front.repository';
import { RemoteConfigService } from '../../config/config.service';
import { StoreContextService } from './store-context.service';
import { DAY_MS, GST_OFFSET_MS } from './store-calendar';
import {
  curatedProposals,
  performanceScore,
  restCandidates,
} from './surfacing';

const REDROP_PICKS = 5;

/** GST month `YYYY-MM` of an instant (Re-Drops are monthly; the retro runs on GST). */
export function gstMonth(at: number): string {
  return new Date(at + GST_OFFSET_MS).toISOString().slice(0, 7);
}

/** The GST month before `month` (`YYYY-MM`). */
export function prevMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export type ProtectedReason = 'new' | 'earned_edition' | 'live_deal';

/**
 * ADM-13 Friday retro (Surfacing #8, #18–20, #24–25, #28–29): one read for
 * the LiveOps Drop Room. Curated proposals are for the NEXT drop week (the
 * pick is written to `store.pedestals` before that week's slot is fixed).
 */
@Injectable()
export class StoreRetroAdminService {
  constructor(
    private readonly store: StoreContextService,
    private readonly repo: StoreFrontRepository,
    private readonly config: RemoteConfigService,
  ) {}

  async retro() {
    const ctx = await this.store.context();
    const s = ctx.cfg.surfacing;
    const now = ctx.now.getTime();
    const stat = (c: string) => this.store.stat(ctx, c);
    const label = (code: string) => {
      const i = CATALOG_BY_CODE.get(code);
      return {
        itemCode: code,
        name: i?.name ?? code,
        rarity: i?.rarity ?? null,
        category: i?.type ?? 'other',
      };
    };

    // Coverage (#1, #29): days since the last shared surfacing; an item never
    // shared counts from its release.
    const active = [...ctx.carPool, ...ctx.soukPool];
    const unseen = active.map((i) => {
      const at =
        stat(i.code).lastSharedAt ?? ctx.rel.releasedAt(i.code) ?? null;
      return {
        itemCode: i.code,
        days: at ? Math.max(0, Math.floor((now - at.getTime()) / DAY_MS)) : 0,
        never: !stat(i.code).lastSharedAt,
      };
    });
    const covered = unseen.filter((u) => u.days < s.guarantee_days).length;
    const alarm = unseen
      .filter((u) => u.days >= s.guarantee_days)
      .sort((a, b) => b.days - a.days);

    // Curated (#8) for the next week: cars not on a pedestal in the 6 weeks
    // before it (this week included), top 3 by interest.
    const weekOf = new Date(ctx.weekStart.getTime() + 7 * DAY_MS);
    const rested = new Set(
      (
        await this.repo.slotsSince(
          'pedestals',
          new Date(weekOf.getTime() - s.curated_rest_weeks * 7 * DAY_MS),
        )
      ).flatMap((r) => r.shared),
    );
    const pick = ctx.cfg.pedestals.find(
      (p) => Date.parse(p.week_of) === weekOf.getTime(),
    );
    const grab = await this.config.get('club_car_grab').catch(() => null);
    const mirageDefault =
      grab?.car_stack.find((c) => ctx.carPool.some((i) => i.code === c)) ??
      null;
    const curated = curatedProposals(ctx.carPool, stat, rested).map((code) => {
      const st = stat(code);
      return {
        ...label(code),
        wishlists: st.wishlists,
        testDrives: st.testDrives,
        itemViews: st.itemViews,
        picked: !!pick?.curated.includes(code),
      };
    });

    // Rest candidates (#18–20): bottom 15 % of the category, 2 cycles. A
    // protected item (#20) is listed with its reason and is never rested.
    const cycles = Array.from(
      { length: s.rest_cycles },
      (_, i) => ctx.cycle - 1 - i,
    ).filter((c) => c >= 0);
    const scores = await this.repo.cycleScores(cycles);
    const byCode = new Map(active.map((i) => [i.code, i]));
    const protectedWhy = (code: string): ProtectedReason | null => {
      const i = byCode.get(code);
      if (!i) return null;
      if (
        now - (ctx.rel.releasedAt(code)?.getTime() ?? 0) <
        s.rest_protect_days * DAY_MS
      )
        return 'new';
      if (i.earnedEdition) return 'earned_edition';
      if (ctx.deals.has(code)) return 'live_deal';
      return null;
    };
    const rest = restCandidates(active, scores, new Set(), s)
      .map((code) => ({
        ...label(code),
        // Buys per 1,000 shared views, last closed cycle (#18).
        buysPer1k:
          Math.round(
            (scores[0]?.get(code) ?? performanceScore(stat(code))) * 10,
          ) / 10,
        protected: protectedWhy(code),
      }))
      .sort((a, b) => Number(!!a.protected) - Number(!!b.protected));

    // Re-Drop picks (#24–25): most-voted items resting 60+ days; votes =
    // free votes + rentals. An item vetoed last month tops this month's list;
    // one vetoed this month drops below the picks.
    const month = gstMonth(now);
    const vetoedIn = (m: string) =>
      new Set(
        (ctx.cfg.redrop_vetoes ?? [])
          .filter((v) => v.month === m)
          .map((v) => v.item),
      );
    const vetoedNow = vetoedIn(month);
    const vetoedBefore = vetoedIn(prevMonth(month));
    const ready = [...ctx.resting.entries()].filter(
      ([, r]) => now - r.restedAt.getTime() >= s.rest_min_days * DAY_MS,
    );
    const votes = await this.repo.voteSplit(
      new Map(ready.map(([c, r]) => [c, r.round])),
    );
    const ranked = ready
      .map(([code, r]) => {
        const v = votes.get(code) ?? { free: 0, rentals: 0 };
        return {
          ...label(code),
          votes: v.free + v.rentals,
          freeVotes: v.free,
          rentals: v.rentals,
          restedAt: r.restedAt.toISOString(),
          vetoed: vetoedNow.has(code),
          vetoedLastMonth: vetoedBefore.has(code),
        };
      })
      .sort(
        (a, b) =>
          Number(b.vetoedLastMonth) - Number(a.vetoedLastMonth) ||
          b.votes - a.votes ||
          a.itemCode.localeCompare(b.itemCode),
      );
    const redrop = [
      ...ranked.filter((r) => !r.vetoed).slice(0, REDROP_PICKS),
      ...ranked.filter((r) => r.vetoed),
    ];

    return {
      data: {
        now: ctx.now.toISOString(),
        weekOf: weekOf.toISOString(),
        cycle: ctx.cycle,
        pools: {
          cars: ctx.carPool.length,
          carCap: s.car_pool_cap,
          accessories: ctx.soukPool.length,
          accessoryCap: s.accessory_pool_cap,
        },
        guaranteeDays: s.guarantee_days,
        coveragePct: active.length
          ? Math.floor((covered * 100) / active.length)
          : 100,
        longestUnseen:
          alarm[0] ?? unseen.sort((a, b) => b.days - a.days)[0] ?? null,
        coverageAlarm: alarm.map((a) => ({ ...label(a.itemCode), ...a })),
        curated,
        pick: pick ? { mirage: pick.mirage, curated: pick.curated } : null,
        mirageDefault,
        restCandidates: rest,
        redropPicks: redrop,
        /** GST month a Veto is recorded under (`store.redrop_vetoes`). */
        vetoMonth: month,
        resting: ctx.resting.size,
      },
    };
  }
}
