import { Injectable } from '@nestjs/common';
import { ClockService } from '../../clock/clock.service';
import { DAY_MS } from './store-calendar';

/**
 * Store time = server time. Outside production only, `STORE_TIME_OFFSET_DAYS`
 * moves the store's clock (dev / Play Mode before the launch drop of
 * 07 Jan 2027); every store time the client gets is on the same clock, with
 * `serverTime`, so countdowns stay right. Ignored in production.
 */
export function storeTimeOffsetMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  if (env.NODE_ENV === 'production') return 0;
  const days = Number(env.STORE_TIME_OFFSET_DAYS ?? 0);
  return Number.isFinite(days) ? Math.round(days * DAY_MS) : 0;
}

/**
 * Outside production only, `STORE_DEV_SALE=<pct>` (25–39) shows an in-memory
 * Seasonal Sale on Souk items while no configured sale is live: Play Mode can
 * show the Sale banner, row and rail dot without editing the shared config.
 * Nothing is written (no sale slot, no deal cooldown). Ignored in production.
 */
export function devSalePct(
  env: NodeJS.ProcessEnv = process.env,
): number | null {
  if (env.NODE_ENV === 'production' || !env.STORE_DEV_SALE) return null;
  const pct = Number(env.STORE_DEV_SALE);
  return Number.isInteger(pct) && pct >= 25 && pct < 40 ? pct : null;
}

@Injectable()
export class StoreClock {
  constructor(private readonly clock: ClockService) {}

  now(): Date {
    return new Date(this.clock.now().getTime() + storeTimeOffsetMs());
  }

  /** Riyadh day of a store instant (shelf refresh, Daily Deal). */
  dayKey(at: Date): string {
    return this.clock.dayKey(at);
  }

  startOfDay(at: Date): Date {
    return this.clock.startOfDay(at);
  }

  startOfNextDay(at: Date): Date {
    return this.clock.startOfNextDay(at);
  }
}
