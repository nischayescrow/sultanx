import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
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
  /** granted (not driven yet) · active · expired · converted (bought). */
  state: 'granted' | 'active' | 'expired' | 'converted';
}

/**
 * M17 rentals. The Daily Reward Day 5 drop-car rental (Car Trial & Rental
 * #12; DR R15; MF4 hook): free, any rarity, once per week; the timer starts
 * on first drive and must start before the Monday reset (`useBy`); it never
 * stacks with or extends a paid rental; at expiry the car shows 'Make it
 * yours' (+ 'Rent it' where rentable). Buying the car converts the rental
 * (Car Trial #9). Paid 1 / 3 / 7-day rentals and the drive come with G07.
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
    else if (row.status === StoreRentalStatus.ACTIVE) {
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
    };
  }

  /** GET /store/rentals: this Captain's rentals that are not over. */
  async list(
    userId: string,
  ): Promise<{ data: RentalView[]; serverTime: string }> {
    const now = this.clock.now();
    const rows = await this.repo.rentalsOf(userId);
    return {
      data: rows
        .map((r) => this.view(r, now))
        .filter((v) => v.state === 'granted' || v.state === 'active'),
      serverTime: now.toISOString(),
    };
  }

  /** The latest rental of a car for this player (car detail STO-05c). */
  async ofCar(userId: string, carCode: string): Promise<RentalView | null> {
    const now = this.clock.now();
    const row = (await this.repo.rentalsOf(userId)).find(
      (r) => r.carCode === carCode,
    );
    return row ? this.view(row, now) : null;
  }

  /**
   * POST /store/rentals/:id/start — the first drive starts the timer (Car
   * Trial #12). Refused after `useBy`, and while a paid rental of the same
   * car runs (never stacks).
   */
  async start(userId: string, rentalId: string): Promise<{ data: RentalView }> {
    const now = this.clock.now();
    const row = await this.repo.findRental(rentalId, userId);
    if (!row)
      throw new NotFoundException({
        code: 'RENTAL_NOT_FOUND',
        message: 'Rental not found',
      });
    const v = this.view(row, now);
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
        this.view(r, now).state === 'active',
    );
    if (paid) {
      throw new ConflictException({
        code: 'RENTAL_PAID_ACTIVE',
        message: 'A paid rental of this car is running',
      });
    }
    const started = await this.repo.startRental(
      row._id,
      now,
      new Date(now.getTime() + row.minutes * 60_000),
    );
    const out = started ?? (await this.repo.findRental(rentalId, userId))!;
    this.analytics.emit({
      name: 'rental_event',
      userId,
      params: {
        action: 'start',
        car_model: CATALOG_BY_CODE.get(row.carCode)?.modelCode ?? '',
        days: 0,
        rg: 0,
        rental_n: 1,
        kind: row.kind,
      },
    });
    return { data: this.view(out, now) };
  }
}
