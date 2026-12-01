import { CATALOG_BY_CODE } from '@/modules/catalog/catalog.data';
import {
  dropKitIssue,
  isThirdDropWeekday,
  STORE_DEFAULTS,
  storeSchema,
} from './store.schema';

/**
 * BF34a row 34 (Ashish 2026-11-30): a drop is one themed car with its full
 * kit; Re-Drops go live on the 3rd Thursday of the month, 20:00 GST.
 */
describe('BF34a row 34 · store drop rules', () => {
  const base = () => structuredClone(STORE_DEFAULTS);

  it('the default drop calendar passes (every drop car has its full kit)', () => {
    expect(storeSchema.safeParse(base()).success).toBe(true);
    for (const d of base().drops) {
      for (const c of d.cars) expect(dropKitIssue(c)).toBeNull();
    }
  });

  it('a drop car with a short kit blocks publishing', () => {
    const code = base().drops[0].cars[0];
    const car = CATALOG_BY_CODE.get(code)!;
    const kit = car.kit;
    try {
      (car as { kit?: string[] }).kit = (kit ?? []).slice(1);
      expect(dropKitIssue(code)).toMatch(/has no full kit/);
      const r = storeSchema.safeParse(base());
      expect(r.success).toBe(false);
      expect(
        r.error?.issues.some(
          (i) =>
            i.path.join('.') === 'drops.0.cars.0' && /full kit/.test(i.message),
        ),
      ).toBe(true);
    } finally {
      (car as { kit?: string[] }).kit = kit;
    }
  });

  it('Re-Drop timing: 3rd Thursday of the month at 20:00 GST only', () => {
    // Feb 2027: Thursdays 4, 11, 18, 25 → the 3rd is Thu 18 Feb.
    expect(isThirdDropWeekday(new Date('2027-02-18T16:00:00Z'), 4, 20)).toBe(
      true,
    );
    expect(isThirdDropWeekday(new Date('2027-02-11T16:00:00Z'), 4, 20)).toBe(
      false,
    );
    expect(isThirdDropWeekday(new Date('2027-02-18T15:00:00Z'), 4, 20)).toBe(
      false,
    );
    // Apr 2027: Thursdays 1, 8, 15 → the 3rd is Thu 15 Apr.
    expect(isThirdDropWeekday(new Date('2027-04-15T16:00:00Z'), 4, 20)).toBe(
      true,
    );
  });

  it('a Re-Drop off the 3rd Thursday is rejected', () => {
    const items = ['CAR-001', 'CAR-002', 'CAR-003'];
    const ok = base();
    ok.redrops = [
      {
        id: 'RD-2027-02',
        name: 'Re-Drop',
        at: '2027-02-18T16:00:00.000Z',
        items,
      },
    ];
    const bad = base();
    bad.redrops = [
      {
        id: 'RD-2027-02',
        name: 'Re-Drop',
        at: '2027-02-04T16:00:00.000Z',
        items,
      },
    ];
    const issuesAt = (cfg: typeof ok) =>
      (storeSchema.safeParse(cfg).error?.issues ?? []).filter(
        (i) => i.path.join('.') === 'redrops.0.at',
      );
    expect(issuesAt(ok)).toEqual([]);
    expect(issuesAt(bad)).toHaveLength(1);
  });
});
