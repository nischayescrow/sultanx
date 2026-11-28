import type { AbConfig } from '@/modules/config/keys/ab.schema';
import {
  AB_EXPOSURE_DAYS,
  buildExposureReport,
  countryCheckOf,
  ex013MismatchAlert,
  exposureDays,
  gammaQ,
  srmTest,
} from './ab-exposure-report';

describe('ab-exposure-report (M26 ADM-33 / 35)', () => {
  describe('srmTest (Q-A02 chi-square, p < 0.001 = invalid)', () => {
    it('matches chi-square table values', () => {
      // df 1: 3.841 → 0.05, 10.828 → 0.001; df 2: 5.991 → 0.05.
      expect(gammaQ(0.5, 3.841 / 2)).toBeCloseTo(0.05, 3);
      expect(gammaQ(0.5, 10.828 / 2)).toBeCloseTo(0.001, 4);
      expect(gammaQ(1, 5.991 / 2)).toBeCloseTo(0.05, 3);
      expect(gammaQ(3.5, 0)).toBe(1);
    });

    it('a clean 50/50 split passes', () => {
      const r = srmTest([5_010, 4_990], [5_000, 5_000])!;
      expect(r.df).toBe(1);
      expect(r.chi_sq).toBeCloseTo(0.04, 6);
      expect(r.p).toBeGreaterThan(0.8);
      expect(r.fail).toBe(false);
    });

    it('flags the GDD test case: an injected 55/45 split', () => {
      const r = srmTest([5_500, 4_500], [5_000, 5_000])!;
      expect(r.chi_sq).toBeCloseTo(100, 6);
      expect(r.p).toBeLessThan(0.001);
      expect(r.fail).toBe(true);
    });

    it('uses the configured weights, not an equal split', () => {
      // 20/80 weights with a 20/80 split: no mismatch.
      expect(srmTest([2_000, 8_000], [2_000, 8_000])!.fail).toBe(false);
      expect(srmTest([5_000, 5_000], [2_000, 8_000])!.fail).toBe(true);
    });

    it('needs exposures and two weighted arms', () => {
      expect(srmTest([0, 0], [5_000, 5_000])).toBeNull();
      expect(srmTest([10, 0], [10_000, 0])).toBeNull();
    });
  });

  it('exposureDays: the last 7 UTC days, oldest first', () => {
    const days = exposureDays(new Date('2027-01-03T23:30:00+03:00'));
    expect(days).toHaveLength(AB_EXPOSURE_DAYS);
    expect(days[0]).toBe('2026-12-28');
    expect(days[6]).toBe('2027-01-03');
  });

  it('buildExposureReport: arms in registry order, holdout apart, zeros filled', () => {
    const ab: AbConfig = {
      experiments: [
        {
          exp_id: 'EX-036',
          name: 'Push cap',
          layer: 'LY-05',
          unit: 'user',
          state: 'running',
          risk_tier: 'low',
          traffic_bp: 10_000,
          variants: [
            { id: 'A', control: true, weight_bp: 5_000, params: {} },
            {
              id: 'B',
              control: false,
              weight_bp: 5_000,
              params: { 'notif_guardrails.daily_cap': 1 },
            },
          ],
        },
        {
          exp_id: 'EX-031',
          name: 'Listed',
          layer: 'LY-05',
          unit: 'user',
          state: 'draft',
          risk_tier: null,
          traffic_bp: 0,
          variants: [
            { id: 'A', control: true, weight_bp: 5_000, params: {} },
            { id: 'B', control: false, weight_bp: 5_000, params: {} },
          ],
        },
      ],
    };
    const days = ['2027-01-02', '2027-01-03'];
    const report = buildExposureReport(
      ab,
      [
        { expId: 'EX-036', variant: 'A', n: 120 },
        { expId: 'EX-036', variant: 'B', n: 80 },
        { expId: 'EX-036', variant: 'holdout', n: 9 },
      ],
      [
        { expId: 'EX-036', variant: 'A', day: '2027-01-03', n: 20 },
        { expId: 'EX-036', variant: 'B', day: '2027-01-02', n: 7 },
        { expId: 'EX-036', variant: 'holdout', day: '2027-01-03', n: 2 },
      ],
      days,
    );
    expect(report.days).toEqual(days);
    const [cap, listed] = report.experiments;
    expect(cap.variants.map((v) => [v.id, v.exposed, v.daily])).toEqual([
      ['A', 120, [0, 20]],
      ['B', 80, [7, 0]],
    ]);
    expect(cap.holdout).toBe(9);
    expect(cap.total).toBe(200);
    expect(cap.srm!.chi_sq).toBeCloseTo(8, 6);
    expect(cap.srm!.fail).toBe(false);
    expect(listed.total).toBe(0);
    expect(listed.srm).toBeNull();
  });
});

describe('EX-013 store-country check (BF16, Maulik §84)', () => {
  it('alert only above 2 % of EX-013 buyers', () => {
    expect(ex013MismatchAlert({ buyers: 0, flagged: 0 })).toBe(false);
    expect(ex013MismatchAlert({ buyers: 50, flagged: 1 })).toBe(false); // 2 %
    expect(ex013MismatchAlert({ buyers: 49, flagged: 1 })).toBe(true); // 2.04 %
    expect(ex013MismatchAlert({ buyers: 100, flagged: 3 })).toBe(true);
  });

  it('monitor row: count, share and alert', () => {
    expect(countryCheckOf({ buyers: 200, flagged: 3 })).toEqual({
      buyers: 200,
      mismatched: 3,
      pct: 1.5,
      alert: false,
    });
    expect(countryCheckOf({ buyers: 3, flagged: 1 })).toEqual({
      buyers: 3,
      mismatched: 1,
      pct: 33.33,
      alert: true,
    });
    expect(countryCheckOf({ buyers: 0, flagged: 0 }).pct).toBe(0);
  });
});
