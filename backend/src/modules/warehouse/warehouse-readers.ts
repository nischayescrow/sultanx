import type {
  AbResult,
  CarBasketWeek,
  ConvergenceWeek,
  WarehouseRead,
  WarehouseReader,
  WarehouseSource,
} from './warehouse.types';

type Env = Record<string, string | undefined>;

/**
 * `fixture` only when asked for and never in production (env validation also
 * refuses it there, so the server would not start).
 */
export function readWarehouseSource(env: Env = process.env): WarehouseSource {
  return env.WAREHOUSE_SOURCE === 'fixture' && env.NODE_ENV !== 'production'
    ? 'fixture'
    : 'none';
}

const empty = <T>(): WarehouseRead<T> => ({
  source: 'none',
  refreshed_at: null,
  rows: null,
});

/** Default until A26: every read is "not connected". */
export class NoneWarehouseReader implements WarehouseReader {
  readonly source = 'none' as const;
  segmentCounts = () => Promise.resolve(empty<Record<string, number>>());
  grabConvergence = () => Promise.resolve(empty<ConvergenceWeek[]>());
  carBasket = () => Promise.resolve(empty<CarBasketWeek[]>());
  abResults = () => Promise.resolve(empty<AbResult>());
}

/** Sample rows for dev screens and tests. Not player data. */
export const WAREHOUSE_FIXTURE = {
  refreshed_at: '2027-02-08T03:00:00.000Z',
  segments: { 'SG-04': 1840, 'SG-09': 620, 'SG-10': 2310 } as Record<
    string,
    number
  >,
  convergence: [
    { week: '2027-W02', grabs: 41, players: 520, reached: 286 },
    { week: '2027-W03', grabs: 44, players: 560, reached: 263 },
    { week: '2027-W04', grabs: 47, players: 610, reached: 207 },
    { week: '2027-W05', grabs: 52, players: 680, reached: 231 },
  ] as ConvergenceWeek[],
  basket: [
    { week: '2027-W02', basket_rc: 3300, median_daily_rc: 345 },
    { week: '2027-W03', basket_rc: 3300, median_daily_rc: 330 },
    { week: '2027-W04', basket_rc: 3300, median_daily_rc: 280 },
    { week: '2027-W05', basket_rc: 3300, median_daily_rc: 270 },
  ] as CarBasketWeek[],
  ab: {
    metric: 'primary',
    arms: [
      { variant: 'A', users: 4980, value: 0.412 },
      { variant: 'B', users: 5020, value: 0.431 },
    ],
    p_value: 0.031,
  } as AbResult,
};

export class FixtureWarehouseReader implements WarehouseReader {
  readonly source = 'fixture' as const;
  private read<T>(rows: T): WarehouseRead<T> {
    return {
      source: 'fixture',
      refreshed_at: WAREHOUSE_FIXTURE.refreshed_at,
      rows,
    };
  }
  segmentCounts = () =>
    Promise.resolve(this.read({ ...WAREHOUSE_FIXTURE.segments }));
  grabConvergence = (weeks: number) =>
    Promise.resolve(this.read(WAREHOUSE_FIXTURE.convergence.slice(-weeks)));
  carBasket = (weeks: number) =>
    Promise.resolve(this.read(WAREHOUSE_FIXTURE.basket.slice(-weeks)));
  abResults = () => Promise.resolve(this.read(WAREHOUSE_FIXTURE.ab));
}
