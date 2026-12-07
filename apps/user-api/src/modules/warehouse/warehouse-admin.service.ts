import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { RemoteConfigService } from '@/modules/config/config.service';
import { WAREHOUSE_READER, type WarehouseReader } from './warehouse.types';

/**
 * Analytics T2 Car Grab funnel: convergence ≥ 50 % is the gate. Since
 * Ashish 2026-12-01 row 15 the live values are `club_car_grab`
 * `convergence_gate_pct` / `convergence_red_flag_pct`; these are the defaults.
 */
export const CONVERGENCE_GATE_PCT = 50;
/** Analytics alerts: weekly convergence < 35 % is the red flag (SEV-3). */
export const CONVERGENCE_RED_FLAG_PCT = 35;
/**
 * Row 15 definition: players who reach the spawn ping ÷ players in the room
 * when the announcement goes out, measured per announcement. Row 19: a
 * week is the average of its announcements' % (each announcement weighs the
 * same), plus how many announcements were under the red flag.
 */
export const CONVERGENCE_DEFINITION =
  "Players who reach the spawn ping ÷ players in the room when the announcement goes out, measured per announcement; the week is the average of each announcement's % (each counts the same)";
/** Tycoon #17 / Analytics T2 CPI: ≈10 median earn-days, band 8-12. */
export const BASKET_TARGET_DAYS = 10;
export const BASKET_BAND_DAYS: readonly [number, number] = [8, 12];
/** Analytics alerts: outside the band 2 consecutive weeks (SEV-2). */
export const BASKET_ALERT_WEEKS = 2;

const DEFAULT_WEEKS = 8;
const MAX_WEEKS = 26;

const round1 = (n: number) => Math.round(n * 10) / 10;

export function weeksParam(raw: string | undefined): number {
  if (raw === undefined || raw === '') return DEFAULT_WEEKS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_WEEKS) {
    throw new BadRequestException({ code: 'WAREHOUSE_BAD_WEEKS' });
  }
  return n;
}

/**
 * BF34b #3 / #15: ADM-05 convergence, ADM-06a Car Basket Index and A/B
 * results from the warehouse reader, with the GDD gates applied here.
 * Every response names its source (`none` / `fixture`).
 */
@Injectable()
export class WarehouseAdminService {
  constructor(
    @Inject(WAREHOUSE_READER) private readonly reader: WarehouseReader,
    @Optional() private readonly config?: RemoteConfigService,
  ) {}

  private async convergenceLimits(): Promise<{ gate: number; red: number }> {
    if (!this.config) {
      return { gate: CONVERGENCE_GATE_PCT, red: CONVERGENCE_RED_FLAG_PCT };
    }
    const g = await this.config.get('club_car_grab');
    return { gate: g.convergence_gate_pct, red: g.convergence_red_flag_pct };
  }

  status() {
    return {
      source: this.reader.source,
      connected: this.reader.source !== 'none',
    };
  }

  async convergence(weeks: number) {
    const read = await this.reader.grabConvergence(weeks);
    const { gate, red } = await this.convergenceLimits();
    return {
      source: read.source,
      refreshed_at: read.refreshed_at,
      definition: CONVERGENCE_DEFINITION,
      gate_pct: gate,
      red_flag_pct: red,
      weeks:
        read.rows?.map((w) => {
          // Row 19: mean of the per-announcement %, not players pooled.
          const each = w.announcement_pct ?? [];
          const pct = each.length
            ? round1(each.reduce((a, b) => a + b, 0) / each.length)
            : null;
          return {
            ...w,
            convergence_pct: pct,
            below_gate: pct !== null && pct < gate,
            red_flag: pct !== null && pct < red,
            /** Row 19: announcements this week under the red flag (35 %). */
            announcements_below_red_flag: each.filter((p) => p < red).length,
          };
        }) ?? null,
    };
  }

  async carBasket(weeks: number) {
    const read = await this.reader.carBasket(weeks);
    const [low, high] = BASKET_BAND_DAYS;
    const rows =
      read.rows?.map((w) => {
        const days =
          w.median_daily_rc > 0
            ? round1(w.basket_rc / w.median_daily_rc)
            : null;
        return {
          ...w,
          earn_days: days,
          in_band: days !== null && days >= low && days <= high,
        };
      }) ?? null;
    const last = rows?.slice(-BASKET_ALERT_WEEKS) ?? [];
    return {
      source: read.source,
      refreshed_at: read.refreshed_at,
      target_days: BASKET_TARGET_DAYS,
      band_days: BASKET_BAND_DAYS,
      weeks: rows,
      /** null when not connected or fewer than 2 weeks of data. */
      alert:
        rows && last.length === BASKET_ALERT_WEEKS
          ? last.every((w) => w.earn_days !== null && !w.in_band)
          : null,
    };
  }

  async abResults(experimentId: string) {
    const read = await this.reader.abResults(experimentId);
    const control = read.rows?.arms.find((a) => a.variant === 'A');
    return {
      source: read.source,
      refreshed_at: read.refreshed_at,
      experiment_id: experimentId,
      result: read.rows
        ? {
            ...read.rows,
            arms: read.rows.arms.map((a) => ({
              ...a,
              lift_pct:
                control && control.value > 0 && a.variant !== 'A'
                  ? round1(((a.value - control.value) * 100) / control.value)
                  : null,
            })),
          }
        : null,
    };
  }
}
