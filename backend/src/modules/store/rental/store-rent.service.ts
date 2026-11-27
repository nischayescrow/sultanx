import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
  Optional,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import { CATALOG_BY_CODE, type CatalogItem } from '../../catalog/catalog.data';
import { ServerAnalyticsService } from '../../analytics/server-analytics.service';
import { AnalyticsExposureService } from '../../analytics/analytics-exposure.service';
import { AbService } from '../../config/ab.service';
import type { StoreConfig } from '../../config/keys/store.schema';
import {
  AB_RENTAL_NOTICE_EXP,
  AB_RENTAL_NOTICE_PARAM,
} from '../../config/keys/ab.schema';
import { ClockService } from '../../clock/clock.service';
import { NotifTriggerService } from '../../notif/notif-trigger.service';
import { WalletService } from '../../wallet/wallet.service';
import { insufficientBalanceError } from '../../wallet/rg-negative';
import {
  StoreFrontRepository,
  type StoreRentalRow,
} from '../repositories/store-front.repository';
import { StoreRentalStatus } from '../schemas/store-front.schema';
import { StoreContextService } from '../front/store-context.service';
import { saleBlock, storeItem } from '../front/store-items';
import { StorePurchaseService } from '../purchase/store-purchase.service';
import { StoreGrantService } from '../purchase/store-grant.service';
import { StoreRentalService, type RentalView } from './store-rental.service';
import {
  RENT_DAYS,
  canRent,
  noticeLeadMs,
  rentPrice,
  type RentDays,
} from './rental-rules';
import {
  RENTAL_SOURCE,
  TimedCarService,
  type TimedRowRef,
} from './timed-car.service';

const DAY_MS = 86_400_000;
const KEY = /^[A-Za-z0-9:_.-]{8,100}$/;

export interface RentResult {
  orderId: string;
  replay: boolean;
  rental: RentalView | null;
  price: number;
  balances: { rc: number; rg: number };
}

/**
 * G07 · paid rentals (STO-07; Car Trial & Rental #4–#11) and the drive of
 * every rental (Day 5 too, #12):
 * - `rent`: 1 / 3 / 7 days for RG through the M17 purchase pipeline (order +
 *   debit + car in, one transaction, idempotent key; never discounted, never
 *   credits RC). Renting again resets the term (#6) and ends a running Day 5
 *   rental of the car (#12: never stacks or extends).
 * - `startDaily`: the Day 5 rental's first drive starts its timer.
 * - `sweep`: a rental whose term is over ends (#8): the car leaves, the
 *   driven car falls back; NT-015 'Keep your build' before the end.
 * The car itself is a timed instance (`TimedCarService`).
 */
@Injectable()
export class StoreRentService {
  private readonly logger = new Logger(StoreRentService.name);

  constructor(
    private readonly repo: StoreFrontRepository,
    private readonly rentals: StoreRentalService,
    private readonly purchases: StorePurchaseService,
    private readonly grants: StoreGrantService,
    private readonly store: StoreContextService,
    private readonly wallet: WalletService,
    private readonly timed: TimedCarService,
    /** Real server time: rentals run on real days, never the dev store offset. */
    private readonly clock: ClockService,
    private readonly analytics: ServerAnalyticsService,
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif: NotifTriggerService,
    @Optional() private readonly ab?: AbService,
    @Optional() private readonly exposures?: AnalyticsExposureService,
  ) {}

  /**
   * EX-037 (Notifications EX-08, LY-05): NT-015 timing for 7-day rentals.
   * A = T-24h (live rule), B = T-6h, C = both. Null when the Captain is not
   * in the test (or it is paused / unreadable): the live rule applies.
   */
  private async rentalNoticeTest(
    userId: string,
  ): Promise<{ variant: string; mode: 't24h' | 't6h' | 'both' } | null> {
    const a = await this.ab?.experimentFor(userId, AB_RENTAL_NOTICE_EXP);
    if (!a) return null;
    const m = a.params[AB_RENTAL_NOTICE_PARAM];
    return {
      variant: a.variant,
      mode: m === 't6h' || m === 'both' ? m : 't24h',
    };
  }

  private car(code: string): CatalogItem {
    const item = storeItem(code);
    if (!item || item.type !== AssetType.CAR_SKIN) {
      throw new ForbiddenException({
        code: 'NOT_RENTABLE',
        message: `${code} is not a store car`,
      });
    }
    return item;
  }

  // ---------------------------------------------------------------- rent

  /** POST /store/rentals: rent a car for 1 / 3 / 7 days (STO-07). */
  async rent(
    userId: string,
    body: { carCode: string; days: number; idempotencyKey: string },
  ): Promise<{ data: RentResult }> {
    if (!KEY.test(body.idempotencyKey ?? '')) {
      throw new BadRequestException({
        code: 'BAD_IDEMPOTENCY_KEY',
        message: 'idempotencyKey: 8–100 of A-Z a-z 0-9 : _ . -',
      });
    }
    if (!(RENT_DAYS as readonly number[]).includes(body.days)) {
      throw new BadRequestException({
        code: 'BAD_TERM',
        message: 'Rent for 1, 3 or 7 days',
      });
    }
    const days = body.days as RentDays;
    const sku = `rental:${body.carCode}:${days}d`;
    const prior = await this.repo.findOrder(userId, body.idempotencyKey);
    if (prior) return { data: await this.result(userId, prior, true, sku) };

    const item = this.car(body.carCode);
    const ctx = await this.store.context();
    const resting = new Set(ctx.resting.keys());
    const block = saleBlock(
      item.code,
      ctx.rel,
      ctx.now,
      resting,
      ctx.redropCodes,
    );
    if (!canRent(item, block)) {
      throw new ForbiddenException({
        code: 'NOT_RENTABLE',
        message: `${item.code} can't be rented`,
      });
    }
    if (await this.grants.owns(userId, item.code)) {
      throw new ConflictException({
        code: 'ALREADY_OWNED',
        message: `${item.code} is already owned`,
      });
    }
    const cfg = await this.store.rentals();
    const price = rentPrice(cfg, item, days);
    if (!price) {
      throw new ForbiddenException({
        code: 'NOT_RENTABLE',
        message: `${item.code} has no rental price`,
      });
    }
    const { data: bal } = await this.wallet.getBalances(userId);
    if (bal.totalRg < price) {
      throw insufficientBalanceError(
        'RG',
        bal.totalRg,
        'Insufficient RG balance!',
        {
          price,
          balance: bal.totalRg,
          short: price - bal.totalRg,
        },
      );
    }

    const now = this.clock.now();
    const geometry = await this.timed.geometry(item);
    const history = await this.repo.paidRentalsOf(userId, item.code);
    const n = history.count + 1;
    const rest = ctx.resting.get(item.code);
    const result = await this.purchases.spend(
      {
        userId,
        key: body.idempotencyKey,
        sku,
        kind: 'rental',
        itemCode: item.code,
        currency: 'RG',
        listPrice: price,
        price,
        deal: null,
        meta: { days, rentalN: n },
      },
      async (session) => {
        const replaced = await this.repo.replaceActiveRentals(
          userId,
          item.code,
          now,
          session,
        );
        const inst = await this.timed.add(
          userId,
          item,
          RENTAL_SOURCE,
          now,
          geometry,
          session,
        );
        // the running rental's car passes to this one (same rows, same config)
        const rows = mergeRows([
          ...replaced.flatMap((r) => r.rows ?? []),
          ...inst.rows,
        ]);
        await this.repo.insertRental(
          {
            userId,
            carCode: item.code,
            kind: 'paid',
            minutes: days * 24 * 60,
            useBy: now,
            startedAt: now,
            endsAt: new Date(now.getTime() + days * DAY_MS),
            status: StoreRentalStatus.ACTIVE,
            key: `paid:${userId}:${body.idempotencyKey}`,
            claimId: null,
            convertedAt: null,
            days,
            priceRg: price,
            orderId: null,
            n,
            voteCycle: rest ? rest.round : null,
            rows,
            madeConfig: inst.madeConfig || replaced.some((r) => r.madeConfig),
            endedAt: null,
            endReason: null,
            notifiedAt: null,
            seenAt: null,
          },
          session,
        );
        return [
          {
            itemCode: item.code,
            assetType: AssetType.CAR_SKIN,
            assetId: item.assetId!,
            kit: false,
          },
        ];
      },
    );
    if (result.created) {
      await this.timed
        .afterAdd(userId)
        .catch((e: unknown) =>
          this.logger.warn(`cache refresh after rental: ${String(e)}`),
        );
      const params = {
        car_model: item.modelCode ?? '',
        days,
        rg: price,
        rental_n: n,
        kind: 'paid',
      };
      this.analytics.emit({
        name: 'rental_event',
        userId,
        params: { action: 'start', ...params },
      });
      // Car Trial #10 / NT-016: the honest math is shown at the 3rd rental
      if (n === 3) {
        this.analytics.emit({
          name: 'rental_event',
          userId,
          params: { action: 'nudge_3rd', ...params },
        });
      }
    }
    return {
      data: await this.result(userId, result.order, !result.created, sku),
    };
  }

  private async result(
    userId: string,
    order: { _id: Types.ObjectId; sku: string; price: number; key: string },
    replay: boolean,
    sku: string,
  ): Promise<RentResult> {
    if (order.sku !== sku) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'This key was used for another purchase',
      });
    }
    const row = await this.repo.rentalByKey(`paid:${userId}:${order.key}`);
    const { data: bal } = await this.wallet.getBalances(userId);
    return {
      orderId: String(order._id),
      replay,
      rental: row ? this.rentals.view(row, this.clock.now()) : null,
      price: order.price,
      balances: { rc: bal.totalRc, rg: bal.totalRg },
    };
  }

  // --------------------------------------------------------- Day 5 drive

  /**
   * POST /store/rentals/:id/start — the Day 5 rental's first drive starts
   * its timer and puts the car in (Car Trial #12). Refused after `useBy`,
   * while a paid rental of the car runs (never stacks), and for an owned car.
   */
  async startDaily(
    userId: string,
    rentalId: string,
  ): Promise<{ data: RentalView }> {
    const now = this.clock.now();
    const row = await this.repo.findRental(rentalId, userId);
    if (!row) {
      throw new NotFoundException({
        code: 'RENTAL_NOT_FOUND',
        message: 'Rental not found',
      });
    }
    const v = this.rentals.view(row, now);
    if (v.state === 'active') return { data: v };
    if (v.state !== 'granted') {
      throw new ConflictException({
        code: 'RENTAL_ENDED',
        message: 'This rental has ended',
      });
    }
    const paid = (await this.repo.rentalsOf(userId)).some(
      (r) =>
        r.kind === 'paid' &&
        r.carCode === row.carCode &&
        this.rentals.view(r, now).state === 'active',
    );
    if (paid) {
      throw new ConflictException({
        code: 'RENTAL_PAID_ACTIVE',
        message: 'A paid rental of this car is running',
      });
    }
    if (await this.grants.owns(userId, row.carCode)) {
      throw new ConflictException({
        code: 'ALREADY_OWNED',
        message: `${row.carCode} is already owned`,
      });
    }
    const item = CATALOG_BY_CODE.get(row.carCode);
    if (!item) {
      throw new NotFoundException({
        code: 'RENTAL_NOT_FOUND',
        message: `${row.carCode} is not in the catalog`,
      });
    }
    const started = await this.repo.startRental(
      row._id,
      now,
      new Date(now.getTime() + row.minutes * 60_000),
    );
    if (!started) {
      const again = await this.repo.findRental(rentalId, userId);
      return { data: this.rentals.view(again!, now) };
    }
    try {
      const geometry = await this.timed.geometry(item);
      const inst = await this.timed.add(
        userId,
        item,
        RENTAL_SOURCE,
        now,
        geometry,
        null,
      );
      await this.repo.setRentalInstance(row._id, inst.rows, inst.madeConfig);
      await this.timed.afterAdd(userId);
    } catch (e) {
      this.logger.error(
        `Day 5 rental ${rentalId}: car not put in: ${String(e)}`,
      );
      throw e;
    }
    this.analytics.emit({
      name: 'rental_event',
      userId,
      params: {
        action: 'start',
        car_model: item.modelCode ?? '',
        days: 0,
        rg: 0,
        rental_n: 1,
        kind: 'daily',
      },
    });
    const out = await this.repo.findRental(rentalId, userId);
    return { data: this.rentals.view(out!, now) };
  }

  /**
   * POST /store/rentals/nudge/:code — BF18 · Car Trial #10: STO-08 was shown
   * for this car (once per car; `first` false on a repeat). The car detail's
   * `rent.nudge` is off from now on.
   */
  async nudgeShown(
    userId: string,
    carCode: string,
  ): Promise<{ data: { carCode: string; shown: true; first: boolean } }> {
    const item = this.car(carCode);
    const first = await this.repo.markRentNudged(
      userId,
      item.code,
      this.clock.now(),
    );
    return { data: { carCode: item.code, shown: true, first } };
  }

  /** POST /store/rentals/:id/seen — the INV-02 rental-ended notice was shown. */
  async seen(userId: string, rentalId: string): Promise<{ ok: boolean }> {
    await this.repo.markRentalSeen(rentalId, userId, this.clock.now());
    return { ok: true };
  }

  // ----------------------------------------------------------------- end

  /**
   * Ends the running rentals whose term is over (Car Trial #8): the car,
   * its placements and its kit leave; owned accessories and the plate stay.
   * `userId` limits it to one Captain (a read path), else the sweep.
   */
  async expireDue(userId?: string): Promise<number> {
    const now = this.clock.now();
    const due = userId
      ? (await this.repo.rentalsOf(userId)).filter(
          (r) =>
            r.status === StoreRentalStatus.ACTIVE &&
            r.endsAt &&
            new Date(r.endsAt).getTime() <= now.getTime(),
        )
      : await this.repo.dueRentals(now);
    let n = 0;
    for (const row of due) {
      try {
        if (await this.end(row, now)) n++;
      } catch (e) {
        this.logger.error(`rental ${String(row._id)} end: ${String(e)}`);
      }
    }
    return n;
  }

  private async end(row: StoreRentalRow, now: Date): Promise<boolean> {
    if (!(await this.repo.markRentalEnded(row._id, now, 'expired'))) {
      return false;
    }
    const userId = String(row.userId);
    const item = CATALOG_BY_CODE.get(row.carCode);
    if (item && (row.rows?.length ?? 0) > 0) {
      // another running rental of the same car keeps it (a replaced row
      // never reaches here; this guards a Day 5 + paid overlap)
      const live = (await this.repo.rentalsOf(userId)).some(
        (r) =>
          r.carCode === row.carCode &&
          r.status === StoreRentalStatus.ACTIVE &&
          String(r._id) !== String(row._id),
      );
      if (!live) {
        await this.timed.remove(userId, item, RENTAL_SOURCE, {
          rows: row.rows ?? [],
          madeConfig: Boolean(row.madeConfig),
        });
      }
    }
    this.analytics.emit({
      name: 'rental_event',
      userId,
      params: {
        action: 'expire',
        car_model: item?.modelCode ?? '',
        days: row.days ?? 0,
        rg: row.priceRg ?? 0,
        rental_n: row.n ?? 1,
        kind: row.kind,
      },
    });
    return true;
  }

  /**
   * NT-015 'Keep your build' (Push + Inbox): a 7-day rental T-24h, a 1- or
   * 3-day rental T-6h; once per rental; not after a mid-term buy (the row
   * is converted then). Returns the notices sent.
   *
   * 1. Plan: a rental entering the window (T-24h with the defaults) gets its
   *    plan once. A 7-day rental does its one EX-037 lookup here, and the
   *    exposure fires here in every arm, B included (Ashish M25 QC, A/B
   *    Rule 19). The plan stores when the first notice is due and, for arm
   *    "both", the second.
   * 2. First notice: rows whose `noticeDueAt` passed. A "both" first notice
   *    sent already inside the T-6h window closes the second one too.
   * 3. Second notice (arm "both"): rows whose `lateDueAt` passed.
   * Each query reads only due rows, oldest end first, so a row skipped
   * never blocks the next ones (Nischay review #1 / #2).
   */
  async noticeDue(): Promise<number> {
    const now = this.clock.now();
    const cfg = await this.store.rentals();
    const H = 3_600_000;
    const short = cfg.expiring_hours.short * H;
    const longest = Math.max(cfg.expiring_hours.long, cfg.expiring_hours.short);

    for (const row of await this.repo.rentalsToPlan(now, longest * H)) {
      try {
        await this.planNotice(row, cfg, now);
      } catch (e) {
        this.logger.error(
          `rental ${String(row._id)} notice plan: ${String(e)}`,
        );
      }
    }

    let n = 0;
    for (const row of await this.repo.rentalsNoticeDue(now)) {
      const left = new Date(row.endsAt!).getTime() - now.getTime();
      const skipLate = row.noticeMode === 'both' && left <= short;
      if (!(await this.repo.markRentalNotified(row._id, now, skipLate))) {
        continue;
      }
      await this.tellRentalEnding(row, String(row.userId), left);
      n++;
    }

    for (const row of await this.repo.rentalsLateNoticeDue(now)) {
      if (!(await this.repo.markRentalNotifiedLate(row._id, now))) continue;
      const left = new Date(row.endsAt!).getTime() - now.getTime();
      await this.tellRentalEnding(row, String(row.userId), left, true);
      n++;
    }
    return n;
  }

  /** Step 1 of `noticeDue` for one rental (see there). */
  private async planNotice(
    row: StoreRentalRow,
    cfg: StoreConfig['rentals'],
    now: Date,
  ): Promise<void> {
    const ends = new Date(row.endsAt!).getTime();
    const userId = String(row.userId);
    const test =
      (row.days ?? 0) >= 7 ? await this.rentalNoticeTest(userId) : null;
    const short = cfg.expiring_hours.short * 3_600_000;
    const lead =
      test?.mode === 't6h' ? short : noticeLeadMs(cfg, row.days ?? null);
    const planned = await this.repo.planRentalNotice(row._id, {
      at: now,
      mode: test?.mode ?? null,
      noticeDueAt: new Date(ends - lead),
      lateDueAt: test?.mode === 'both' ? new Date(ends - short) : null,
    });
    // EV-039: exposure = the first 7-day rental reaching T-24h, every arm.
    if (planned && test) {
      void this.exposures?.exposeOnce(
        userId,
        AB_RENTAL_NOTICE_EXP,
        test.variant,
      );
    }
  }

  private async tellRentalEnding(
    row: { _id: Types.ObjectId; carCode: string },
    userId: string,
    left: number,
    late = false,
  ): Promise<void> {
    const item = CATALOG_BY_CODE.get(row.carCode);
    await this.notif.rentalExpiring({
      userId,
      rentalId: String(row._id),
      carCode: row.carCode,
      carName: item?.name ?? row.carCode,
      hoursLeft: Math.max(1, Math.round(left / 3_600_000)),
      ...(late ? { late: true } : {}),
    });
  }
}

function mergeRows(rows: readonly TimedRowRef[]): TimedRowRef[] {
  const seen = new Set<string>();
  const out: TimedRowRef[] = [];
  for (const r of rows) {
    const k = `${r.field}:${r.assetId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ field: r.field, assetId: r.assetId });
  }
  return out;
}
