/**
 * BF34b #3 / #15 / NEW-15 (Maulik §101.2): admin reads that need the
 * Firebase → BigQuery export (plan external item A26, Nischay). Until A26 is
 * linked the server reads them through this interface: `none` (default,
 * every read says "not connected") or `fixture` (fixed sample rows for dev /
 * tests; refused in production). The real BigQuery reader plugs in here
 * when A26 is done; real player data starts at soft launch (1 Jan 2027).
 *
 * No personal data: every row is an aggregate.
 */
export const WAREHOUSE_READER = Symbol('WAREHOUSE_READER');

export const WAREHOUSE_SOURCES = ['none', 'fixture'] as const;
export type WarehouseSource = (typeof WAREHOUSE_SOURCES)[number];

/** One read: `rows` is null when the warehouse is not connected. */
export interface WarehouseRead<T> {
  source: WarehouseSource;
  /** When the warehouse last refreshed this table (ISO), else null. */
  refreshed_at: string | null;
  rows: T | null;
}

/**
 * ADM-05 · Drift Club convergence per ISO week (Drift Club "Convergence
 * rate": players reaching the spawn ping ÷ players in room).
 */
export interface ConvergenceWeek {
  /** ISO week, e.g. `2027-W05`. */
  week: string;
  /** Car Grab announcements in the week. */
  grabs: number;
  /** Players in the room when each announcement went out, summed. */
  players: number;
  /** Of them, players who reached the spawn ping, summed. */
  reached: number;
  /**
   * Ashish row 19: each announcement's convergence % (reached ÷ in room ×
   * 100), one entry per announcement. Aggregates only, no player ids.
   */
  announcement_pct: number[];
}

/** ADM-06a · Car Basket Index inputs per ISO week (Analytics T2 CPI). */
export interface CarBasketWeek {
  week: string;
  /** Common car + mid accessory + weekly Souk item, in RC. */
  basket_rc: number;
  /** Median daily RC income of active Captains. */
  median_daily_rc: number;
}

/** #15 · one A/B arm's primary-metric result. */
export interface AbArmResult {
  variant: string;
  users: number;
  /** Primary metric value for the arm (rate 0-1 or a mean). */
  value: number;
}

export interface AbResult {
  metric: string;
  arms: AbArmResult[];
  /** Two-sided p-value of the primary metric, B vs A. */
  p_value: number | null;
}

export interface WarehouseReader {
  readonly source: WarehouseSource;
  /** NEW-15 · Captains per segment id (BigQuery-backed segments). */
  segmentCounts(): Promise<WarehouseRead<Record<string, number>>>;
  /** ADM-05 · the last `weeks` ISO weeks, oldest first. */
  grabConvergence(weeks: number): Promise<WarehouseRead<ConvergenceWeek[]>>;
  /** ADM-06a · the last `weeks` ISO weeks, oldest first. */
  carBasket(weeks: number): Promise<WarehouseRead<CarBasketWeek[]>>;
  /** #15 · results for one experiment (null rows when none yet). */
  abResults(experimentId: string): Promise<WarehouseRead<AbResult>>;
}
