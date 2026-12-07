import { storeApprovalChange } from './registry';
import { STORE_DEFAULTS } from './store.schema';

/**
 * BF34a NEW-4 (Ashish 2026-11-30 #9, Maulik §98): store drops and Re-Drops
 * need Bilkesh's (LEAD) approval, like the price changes (deals, sales).
 */
describe('BF34a NEW-4 · store approval rule', () => {
  const base = () => structuredClone(STORE_DEFAULTS);

  it('no change, or a pedestal / surfacing change: no approval', () => {
    expect(storeApprovalChange(base(), base())).toBeNull();
    const next = base();
    next.pedestals = [
      { week_of: '2027-01-07T16:00:00.000Z', mirage: null, curated: [] },
    ];
    next.surfacing.strip_min = 5;
    expect(storeApprovalChange(next, base())).toBeNull();
  });

  it('a drop change needs approval', () => {
    const next = base();
    expect(next.drops.length).toBeGreaterThan(0);
    next.drops[0] = { ...next.drops[0], name: 'Renamed drop' };
    expect(storeApprovalChange(next, base())).toBe('store drops');
  });

  it('a Re-Drop change needs approval', () => {
    const next = base();
    next.redrops = [
      {
        id: 'RD-2027-02',
        name: 'Re-Drop',
        at: '2027-02-04T16:00:00.000Z',
        items: ['CAR-001', 'CAR-002', 'CAR-003'],
      },
    ];
    expect(storeApprovalChange(next, base())).toBe('store Re-Drops');
  });

  it('prices and drops together are both named', () => {
    const next = base();
    next.daily_deal = { ...next.daily_deal, depth_pct: 30 };
    next.drops = next.drops.slice(1);
    expect(storeApprovalChange(next, base())).toBe(
      'store prices: Daily Deal; store drops',
    );
  });
});
