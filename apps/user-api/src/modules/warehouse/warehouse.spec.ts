import { BadRequestException } from '@nestjs/common';
import { validate } from '@/config/env/env.validation';
import {
  FixtureWarehouseReader,
  NoneWarehouseReader,
  readWarehouseSource,
} from './warehouse-readers';
import { WarehouseAdminService, weeksParam } from './warehouse-admin.service';
import type { WarehouseReader } from './warehouse.types';

const svc = (reader: WarehouseReader) => new WarehouseAdminService(reader);

describe('BF34b #3 / #15 warehouse reader', () => {
  it('fixture only when asked for and never in production', () => {
    expect(readWarehouseSource({})).toBe('none');
    expect(
      readWarehouseSource({
        WAREHOUSE_SOURCE: 'fixture',
        NODE_ENV: 'development',
      }),
    ).toBe('fixture');
    expect(
      readWarehouseSource({
        WAREHOUSE_SOURCE: 'fixture',
        NODE_ENV: 'production',
      }),
    ).toBe('none');
  });

  it('env validation refuses WAREHOUSE_SOURCE=fixture in production', () => {
    const base = {
      PORT: '1',
      MONGODB_URI: 'x',
      REDIS_HOST: 'x',
      REDIS_PORT: '1',
      REDIS_USERNAME: 'x',
      REDIS_PASSWORD: 'x',
      CACHE_TTL: '1',
      GOOGLE_CLIENT_ID: 'x',
      GOOGLE_CLIENT_SECRET: 'x',
      ACCESS_TOKEN_SECRET: 'x',
      ACCESS_TOKEN_EXPIRES_IN: '1h',
      REFRESH_TOKEN_SECRET: 'x',
      REFRESH_TOKEN_EXPIRES_IN: '1d',
      FIREBASE_PROJECT_ID: 'x',
      FIREBASE_CLIENT_EMAIL: 'x',
      FIREBASE_PRIVATE_KEY: 'x',
      APPLE_CLIENT_ID: 'x',
      LEVEL_BASE_XP: '1',
      LEVEL_MUTIPLIER: '1',
      DEFAULT_LANGUAGE: 'en',
      THROTTLE_SHORT_TTL_MS: '1',
      THROTTLE_SHORT_LIMIT: '1',
      THROTTLE_TTL_MS: '1',
      THROTTLE_LIMIT: '1',
    };
    expect(() =>
      validate({ ...base, WAREHOUSE_SOURCE: 'fixture' }),
    ).not.toThrow();
    expect(() =>
      validate({
        ...base,
        WAREHOUSE_SOURCE: 'fixture',
        NODE_ENV: 'production',
      }),
    ).toThrow(/WAREHOUSE_SOURCE/);
    expect(() => validate({ ...base, WAREHOUSE_SOURCE: 'bigquery' })).toThrow();
  });

  it('not connected: every read names source none with null rows', async () => {
    const s = svc(new NoneWarehouseReader());
    expect(s.status()).toEqual({ source: 'none', connected: false });
    expect(await s.convergence(8)).toMatchObject({
      source: 'none',
      weeks: null,
      gate_pct: 50,
    });
    expect(await s.carBasket(8)).toMatchObject({
      source: 'none',
      weeks: null,
      alert: null,
    });
    expect(await s.abResults('EX-009')).toMatchObject({
      source: 'none',
      result: null,
    });
  });

  it('ADM-05: convergence % per week against the 50 % gate and the 35 % red flag', async () => {
    const out = await svc(new FixtureWarehouseReader()).convergence(4);
    expect(out.source).toBe('fixture');
    expect(
      out.weeks?.map((w) => [
        w.convergence_pct,
        w.below_gate,
        w.red_flag,
        w.announcements_below_red_flag,
      ]),
    ).toEqual([
      [55, false, false, 0],
      [47, true, false, 0],
      [33.9, true, true, 3],
      [34, true, true, 3],
    ]);
  });

  it('Ashish row 19: the week is the mean of each announcement % (a big room does not outweigh a small one)', async () => {
    const reader = {
      source: 'fixture',
      grabConvergence: async () => ({
        source: 'fixture',
        refreshed_at: null,
        rows: [
          {
            week: '2027-W06',
            grabs: 2,
            // 900 of 1000 in a big room (90 %), 1 of 10 in a small one (10 %):
            // pooled would be 89.2 %; the mean is 50 %.
            players: 1010,
            reached: 901,
            announcement_pct: [90, 10],
          },
          {
            week: '2027-W07',
            grabs: 0,
            players: 0,
            reached: 0,
            announcement_pct: [],
          },
        ],
      }),
    };
    const out = await svc(reader as never).convergence(2);
    expect(
      out.weeks?.map((w) => [
        w.convergence_pct,
        w.red_flag,
        w.announcements_below_red_flag,
      ]),
    ).toEqual([
      [50, false, 1],
      [null, false, 0],
    ]);
  });

  it('Ashish row 15: gate and red flag come from club_car_grab', async () => {
    const config = {
      get: jest.fn(async () => ({
        convergence_gate_pct: 48,
        convergence_red_flag_pct: 34,
      })),
    };
    const out = await new WarehouseAdminService(
      new FixtureWarehouseReader(),
      config as never,
    ).convergence(4);
    expect(config.get).toHaveBeenCalledWith('club_car_grab');
    expect(out).toMatchObject({ gate_pct: 48, red_flag_pct: 34 });
    expect(out.definition).toMatch(/per announcement/);
    expect(
      out.weeks?.map((w) => [
        w.below_gate,
        w.red_flag,
        w.announcements_below_red_flag,
      ]),
    ).toEqual([
      [false, false, 0],
      [true, false, 0],
      [true, true, 3],
      [true, false, 1],
    ]);
  });

  it('ADM-06a: earn-days = basket ÷ median daily RC; alert after 2 weeks outside 8-12', async () => {
    const out = await svc(new FixtureWarehouseReader()).carBasket(4);
    expect(out.weeks?.map((w) => [w.earn_days, w.in_band])).toEqual([
      [9.6, true],
      [10, true],
      [11.8, true],
      [12.2, false],
    ]);
    expect(out.alert).toBe(false);
    const reader = {
      source: 'fixture',
      carBasket: async () => ({
        source: 'fixture',
        refreshed_at: null,
        rows: [
          { week: 'W1', basket_rc: 3300, median_daily_rc: 250 },
          { week: 'W2', basket_rc: 3300, median_daily_rc: 260 },
        ],
      }),
    } as unknown as WarehouseReader;
    expect((await svc(reader).carBasket(2)).alert).toBe(true);
  });

  it('#15: A/B arms get lift vs A', async () => {
    const out = await svc(new FixtureWarehouseReader()).abResults('EX-009');
    expect(out.result?.arms.map((a) => [a.variant, a.lift_pct])).toEqual([
      ['A', null],
      ['B', 4.6],
    ]);
    expect(out.result?.p_value).toBe(0.031);
  });

  it('weeks param: default 8, 1-26 only', () => {
    expect(weeksParam(undefined)).toBe(8);
    expect(weeksParam('12')).toBe(12);
    expect(() => weeksParam('0')).toThrow(BadRequestException);
    expect(() => weeksParam('27')).toThrow(BadRequestException);
  });
});
