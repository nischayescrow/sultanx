import api from "../../lib/api";

/**
 * BF34b #3 / #15 warehouse reads (display only). `source: "none"` and
 * `weeks: null` until the BigQuery reader (A26) is connected.
 */
type WarehouseRead = { source: "none" | "fixture" | string; refreshed_at: string | null };

export type ConvergenceRead = WarehouseRead & {
  /** Row 15 definition text from the game. */
  definition?: string;
  gate_pct: number;
  red_flag_pct: number;
  weeks:
    | {
        week: string;
        grabs: number;
        players: number;
        reached: number;
        /** Row 19: average of each announcement's % (each counts the same). */
        convergence_pct: number | null;
        below_gate: boolean;
        red_flag: boolean;
        /** Row 19: announcements this week under the red flag. */
        announcements_below_red_flag?: number;
      }[]
    | null;
};

export type CarBasketRead = WarehouseRead & {
  target_days: number;
  band_days: [number, number];
  weeks:
    | {
        week: string;
        basket_rc: number;
        median_daily_rc: number | null;
        earn_days: number | null;
        in_band: boolean | null;
      }[]
    | null;
  alert: boolean | null;
};

export const fetchConvergence = (weeks = 8) =>
  api.get<{ data: ConvergenceRead }>(
    `/admin/warehouse/convergence?weeks=${weeks}`,
  );

export const fetchCarBasket = (weeks = 8) =>
  api.get<{ data: CarBasketRead }>(
    `/admin/warehouse/car-basket?weeks=${weeks}`,
  );

export const lastWeek = <W,>(weeks: W[] | null | undefined): W | null =>
  weeks && weeks.length ? weeks[weeks.length - 1] : null;
