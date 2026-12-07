import { captainRate, regularRate } from '../../wallet/income-rate';
import { soonestFirst, wishEta, type WishEta } from './wishlist-eta';

/** ECO-04a board: balance 1,300; the Regular Captain rate, default 320 a day (ADM-42). */
const HAVE = 1_300;
const PER_DAY = 320;

describe('M22 ECO-04/05 wishlist ETA (server-computed)', () => {
  it('ECO-04a board rows: ready, 3, 4 and 28 days away, resting', () => {
    expect(wishEta(600, HAVE, PER_DAY, false)).toEqual({
      state: 'ready',
      have: 1_300,
      price: 600,
      to_go: 0,
      eta_days: 0,
    });
    expect(wishEta(2_000, HAVE, PER_DAY, false).eta_days).toBe(3); // ceil(700 ÷ 320)
    expect(wishEta(2_500, HAVE, PER_DAY, false)).toMatchObject({
      state: 'away',
      to_go: 1_200,
      eta_days: 4,
    });
    expect(wishEta(10_000, HAVE, PER_DAY, false).eta_days).toBe(28); // ceil(8,700 ÷ 320); 29 at 300
    expect(wishEta(4_000, HAVE, PER_DAY, true)).toMatchObject({
      state: 'resting',
      eta_days: null,
    });
  });

  it('RG-only items are not tracked (ECO-05d)', () => {
    expect(wishEta(null, HAVE, PER_DAY, false)).toMatchObject({
      state: 'rg_only',
      price: null,
      eta_days: null,
    });
  });

  it('the ETA follows the income: same item, higher income → fewer days', () => {
    expect(wishEta(2_500, HAVE, 600, false).eta_days).toBe(2);
    expect(wishEta(2_500, HAVE, 100, false).eta_days).toBe(12);
  });

  it('soonest first: ready → fewest days → RG only → resting, ties by time added', () => {
    const at = (m: number) => new Date(Date.UTC(2026, 10, 23, 0, m));
    const rows: { name: string; wish: WishEta; at: Date }[] = [
      { name: 'resting', wish: wishEta(4_000, HAVE, PER_DAY, true), at: at(0) },
      { name: '28', wish: wishEta(10_000, HAVE, PER_DAY, false), at: at(1) },
      { name: 'rg', wish: wishEta(null, HAVE, PER_DAY, false), at: at(2) },
      { name: '4', wish: wishEta(2_500, HAVE, PER_DAY, false), at: at(3) },
      { name: 'ready', wish: wishEta(600, HAVE, PER_DAY, false), at: at(4) },
      { name: '3', wish: wishEta(2_000, HAVE, PER_DAY, false), at: at(5) },
    ];
    expect([...rows].sort(soonestFirst).map((r) => r.name)).toEqual([
      'ready',
      '3',
      '4',
      '28',
      'rg',
      'resting',
    ]);
  });
});

describe('M22 ECO-04 days away at the Regular Captain rate (Maulik §47)', () => {
  it('days = ceil(RC to go ÷ 320): 1,200 → 4 days, 1 → 1 day, 0 → ready', () => {
    expect(wishEta(2_500, 1_300, 320, false)).toMatchObject({
      state: 'away',
      to_go: 1_200,
      eta_days: 4,
    });
    expect(wishEta(2_500, 2_499, 320, false)).toMatchObject({
      state: 'away',
      to_go: 1,
      eta_days: 1,
    });
    expect(wishEta(2_500, 2_500, 320, false)).toMatchObject({
      state: 'ready',
      to_go: 0,
      eta_days: 0,
    });
  });

  it('the regular rate is the live-ops value (default 320, ADM-42)', () => {
    expect(regularRate(300)).toEqual({ per_day: 300, basis: 'regular' });
    expect(regularRate(320)).toEqual({ per_day: 320, basis: 'regular' });
    expect(regularRate(undefined)).toEqual({ per_day: 320, basis: 'regular' });
    expect(wishEta(2_500, 1_300, 300, false).eta_days).toBe(4); // ceil(1,200 ÷ 300)
  });

  describe('BF13 · own income after 7 days of history (Tycoon #9, Maulik §54)', () => {
    it('7+ days of history: the own 7-day average, floored', () => {
      // 2,800 RC over the last 7 full days → 400 a day
      expect(captainRate(320, 7, 2_800)).toEqual({
        per_day: 400,
        basis: 'own',
      });
      expect(captainRate(320, 30, 2_806)).toEqual({
        per_day: 400,
        basis: 'own',
      });
      expect(captainRate(undefined, 8, 700)).toEqual({
        per_day: 100,
        basis: 'own',
      });
    });

    it('under 7 days of history: regular_rc_per_day (320), whatever was earned', () => {
      expect(captainRate(320, 6, 9_999)).toEqual({
        per_day: 320,
        basis: 'regular',
      });
      expect(captainRate(undefined, 0, 0)).toEqual({
        per_day: 320,
        basis: 'regular',
      });
      expect(captainRate(350, 3, 2_800)).toEqual({
        per_day: 350,
        basis: 'regular',
      });
    });

    it('an own average under 1 RC a day falls back to the regular rate', () => {
      expect(captainRate(320, 10, 0)).toEqual({
        per_day: 320,
        basis: 'regular',
      });
      expect(captainRate(320, 10, 6)).toEqual({
        per_day: 320,
        basis: 'regular',
      });
      expect(captainRate(320, 10, 7)).toEqual({ per_day: 1, basis: 'own' });
    });

    it('days = ceil(to go ÷ rate) with either basis', () => {
      const own = captainRate(320, 7, 2_800); // 400
      expect(wishEta(2_500, 1_300, own.per_day, false).eta_days).toBe(3); // ceil(1,200 ÷ 400)
      expect(wishEta(2_500, 1_299, own.per_day, false).eta_days).toBe(4); // ceil(1,201 ÷ 400)
      const reg = captainRate(320, 6, 2_800); // 320
      expect(wishEta(2_500, 1_300, reg.per_day, false).eta_days).toBe(4); // ceil(1,200 ÷ 320)
      expect(wishEta(9_000, 300, reg.per_day, false).eta_days).toBe(28); // ceil(8,700 ÷ 320)
    });
  });
});
