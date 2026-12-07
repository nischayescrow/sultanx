import { Injectable, Logger } from '@nestjs/common';
import { CATALOG_BY_CODE } from '../../catalog/catalog.data';
import { ServerAnalyticsService } from '../../analytics/server-analytics.service';
import type {
  DailyRentalGrant,
  DailyRentalGranter,
} from '../../daily-reward/daily-rental.hook';
import {
  StoreFrontRepository,
  type StoreRentalRow,
} from '../repositories/store-front.repository';
import { StoreRentalStatus } from '../schemas/store-front.schema';
import { ClockService } from '../../clock/clock.service';

export interface RentalView {
  rentalId: string;
  carCode: string;
  kind: 'daily' | 'paid';
  minutes: number;
  useBy: string;
  startedAt: string | null;
  endsAt: string | null;
  /**
   * granted (not driven yet) · active · expired · converted (bought) ·
   * replaced (a new rental of the car took over; Car Trial #6, #12).
   */
  state: 'granted' | 'active' | 'expired' | 'converted' | 'replaced';
  /** G07 paid: term in days, RG paid, n-th paid rental of this car. */
  days: number | null;
  priceRg: number | null;
  rentalN: number | null;
  endedAt: string | null;
}

/**
 * M17 rentals. The Daily Reward Day 5 drop-car rental (Car Trial & Rental
 * #12; DR R15; MF4 hook): free, any rarity, once per week; the timer starts
 * on first drive and must start before the Monday reset (`useBy`); it never
 * stacks with or extends a paid rental; at expiry the car shows 'Make it
 * yours' (+ 'Rent it' where rentable). Buying the car converts the rental
 * (Car Trial #9). G07: paid 1 / 3 / 7-day rentals, the drive (timed car
 * instance) and the end are `StoreRentService` (store module).
 */
@Injectable()
export class StoreRentalService implements DailyRentalGranter {
  private readonly logger = new Logger(StoreRentalService.name);

  constructor(
    private readonly repo: StoreFrontRepository,
    /** Real server time: rentals run on real days, never the dev store offset. */
    private readonly clock: ClockService,
    private readonly analytics: ServerAnalyticsService,
  ) {}

  /** DAILY_RENTAL_GRANTER: idempotent on the weekly key. */
  async grant(rental: DailyRentalGrant): Promise<{ rentalId: string }> {
    const row = await this.repo.grantRental({
      userId: rental.userId,
      carCode: rental.carId,
      kind: 'daily',
      minutes: rental.minutes,
      useBy: rental.useBy,
      startedAt: null,
      endsAt: null,
      status: StoreRentalStatus.GRANTED,
      key: rental.idempotencyKey,
      claimId: rental.claimId,
      convertedAt: null,
    });
    this.analytics.emit({
      name: 'rental_event',
      userId: rental.userId,
      params: {
        action: 'grant',
        car_model: CATALOG_BY_CODE.get(rental.carId)?.modelCode ?? '',
        days: 0,
        rg: 0,
        rental_n: 1,
        kind: 'daily',
      },
    });
    return { rentalId: String(row._id) };
  }

  view(row: StoreRentalRow, now: Date): RentalView {
    const ends = row.endsAt ? new Date(row.endsAt) : null;
    const useBy = new Date(row.useBy);
    let state: RentalView['state'];
    if (row.status === StoreRentalStatus.CONVERTED) state = 'converted';
    else if (row.status === StoreRentalStatus.ENDED) {
      state = row.endReason === 'replaced' ? 'replaced' : 'expired';
    } else if (row.status === StoreRentalStatus.ACTIVE) {
      state = ends && ends.getTime() > now.getTime() ? 'active' : 'expired';
    } else state = useBy.getTime() > now.getTime() ? 'granted' : 'expired';
    return {
      rentalId: String(row._id),
      carCode: row.carCode,
      kind: row.kind,
      minutes: row.minutes,
      useBy: useBy.toISOString(),
      startedAt: row.startedAt ? new Date(row.startedAt).toISOString() : null,
      endsAt: ends ? ends.toISOString() : null,
      state,
      days: row.days ?? null,
      priceRg: row.priceRg ?? null,
      rentalN: row.n ?? null,
      endedAt: row.endedAt ? new Date(row.endedAt).toISOString() : null,
    };
  }

  /**
   * GET /store/rentals: this Captain's rentals that are not over (`data`),
   * and the ones that ran out in the last 7 days and were not acknowledged
   * yet (`ended`: the INV-02 rental-ended notice; Car Trial #8, #12).
   */
  async list(userId: string): Promise<{
    data: RentalView[];
    ended: RentalView[];
    serverTime: string;
  }> {
    const now = this.clock.now();
    const rows = await this.repo.rentalsOf(userId);
    const recent = now.getTime() - 7 * 86_400_000;
    return {
      data: rows
        .map((r) => this.view(r, now))
        .filter((v) => v.state === 'granted' || v.state === 'active'),
      ended: rows
        .filter(
          (r) =>
            r.status === StoreRentalStatus.ENDED &&
            r.endReason === 'expired' &&
            !r.seenAt &&
            r.endedAt &&
            new Date(r.endedAt).getTime() >= recent,
        )
        .map((r) => this.view(r, now)),
      serverTime: now.toISOString(),
    };
  }

  /**
   * The rental of a car shown on its detail (STO-05b / 05c): a running one
   * first, else the newest.
   */
  async ofCar(
    userId: string,
    carCode: string,
    kind?: 'daily' | 'paid',
  ): Promise<RentalView | null> {
    const now = this.clock.now();
    const rows = (await this.repo.rentalsOf(userId)).filter(
      (r) => r.carCode === carCode && (!kind || r.kind === kind),
    );
    const views = rows.map((r) => this.view(r, now));
    return (
      views.find((v) => v.state === 'active') ??
      views.find((v) => v.state === 'granted') ??
      views[0] ??
      null
    );
  }
}
