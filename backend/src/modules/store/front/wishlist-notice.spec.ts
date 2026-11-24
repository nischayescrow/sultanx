import {
  canSendThisWeek,
  pickNotice,
  wishCandidates,
  wishPushCopy,
  type WishItemState,
  type WishNoticeCandidate,
} from './wishlist-notice';

const at = (d: number) => new Date(Date.UTC(2026, 10, d));
const item = (o: Partial<WishItemState> = {}): WishItemState => ({
  code: 'RIM-003',
  name: 'Falcon Split',
  at: at(1),
  priceRc: 2_500,
  priceRg: 250,
  owned: false,
  sellable: true,
  redropId: null,
  deal: null,
  ...o,
});

describe('M22 NT-012 wishlist notice triggers', () => {
  it('affordable when the balance reaches the RC price (ECO-05e)', () => {
    const { candidates } = wishCandidates([item()], 2_640, new Set());
    expect(candidates).toEqual([
      expect.objectContaining({
        kind: 'afford',
        key: 'afford:RIM-003',
        have: 2_640,
        price: 2_500,
      }),
    ]);
    expect(wishCandidates([item()], 2_499, new Set()).candidates).toEqual([]);
  });

  it('back in stock once per Re-Drop (ECO-05f)', () => {
    const it = item({ redropId: 'RD-02' });
    const first = wishCandidates([it], 1_300, new Set()).candidates;
    expect(first).toEqual([
      expect.objectContaining({ kind: 'stock', key: 'stock:RIM-003:RD-02' }),
    ]);
    expect(
      wishCandidates([it], 1_300, new Set(['stock:RIM-003:RD-02'])).candidates,
    ).toEqual([]);
  });

  it('never when owned, RG only or not on sale (resting)', () => {
    for (const o of [
      { owned: true },
      { priceRc: null },
      { sellable: false, redropId: 'RD-02' },
    ])
      expect(
        wishCandidates([item(o)], 9_999, new Set()).candidates,
      ).toEqual([]);
  });

  it('on sale = a discount on the RG price, once per discount (ECO-05g, Ashish Q6)', () => {
    const deal = { id: 'DSC-001:2026-11-24', pct: 20, endsAt: at(25) };
    const it = item({ deal });
    expect(wishCandidates([it], 1_300, new Set()).candidates).toEqual([
      expect.objectContaining({
        kind: 'sale',
        key: 'sale:RIM-003:DSC-001:2026-11-24',
        price: 200, // 250 RG × 0.8, rounded down to 10 RG
        was: 250,
        pct: 20,
        endsAt: at(25),
      }),
    ]);
    // once per discount; the next day's deal is a new discount
    expect(
      wishCandidates([it], 1_300, new Set(['sale:RIM-003:DSC-001:2026-11-24']))
        .candidates,
    ).toEqual([]);
    expect(
      wishCandidates(
        [item({ deal: { ...deal, id: 'DSC-001:2026-11-25' } })],
        1_300,
        new Set(['sale:RIM-003:DSC-001:2026-11-24']),
      ).candidates.map((c) => c.key),
    ).toEqual(['sale:RIM-003:DSC-001:2026-11-25']);
    // RC-only items never; owned / resting never
    for (const o of [
      { priceRg: null },
      { owned: true },
      { sellable: false },
    ])
      expect(
        wishCandidates([item({ deal, ...o })], 1_300, new Set()).candidates,
      ).toEqual([]);
    // on sale and affordable together → the sale is the one notice
    const both = wishCandidates([it], 2_640, new Set()).candidates;
    expect(both.map((c) => c.kind).sort()).toEqual(['afford', 'sale']);
    expect(pickNotice(both)?.kind).toBe('sale');
  });

  it('affordable fires once per stretch: the key clears when out of reach again', () => {
    const sent = new Set(['afford:RIM-003']);
    expect(wishCandidates([item()], 2_600, sent)).toEqual({
      candidates: [],
      clear: [],
    });
    expect(wishCandidates([item()], 1_000, sent).clear).toEqual([
      'afford:RIM-003',
    ]);
  });

  it('two triggers together → ONE notice: on sale → affordable → back in stock', () => {
    const c = (kind: WishNoticeCandidate['kind'], d: number) =>
      ({ kind, code: kind, name: kind, key: kind, at: at(d), have: 0, price: 1 }) as WishNoticeCandidate;
    expect(pickNotice([c('stock', 1), c('afford', 5), c('sale', 9)])?.kind).toBe('sale');
    expect(pickNotice([c('stock', 1), c('afford', 5)])?.kind).toBe('afford');
    expect(pickNotice([c('stock', 1)])?.kind).toBe('stock');
    // same kind: the oldest wish first
    expect(pickNotice([c('afford', 5), { ...c('afford', 2), code: 'old' }])?.code).toBe('old');
    expect(pickNotice([])).toBeNull();
  });

  it('max one wishlist push a week', () => {
    expect(canSendThisWeek(null, '2026-11-23')).toBe(true);
    expect(canSendThisWeek('2026-11-16', '2026-11-23')).toBe(true);
    expect(canSendThisWeek('2026-11-23', '2026-11-23')).toBe(false);
  });

  it('push copy: Notifications NT-012 + the affordable line; ECO-05g sale copy', () => {
    const base = { code: 'RIM-003', name: 'Falcon Split', key: 'k', at: at(1) };
    expect(wishPushCopy({ ...base, kind: 'stock', have: 1_300, price: 2_500 })).toEqual({
      title: 'Your wishlist item is in reach',
      body: 'Falcon Split is available - you have 1,300 of 2,500 RC.',
      cta: 'View Item',
    });
    expect(wishPushCopy({ ...base, kind: 'afford', have: 2_640, price: 2_500 }).body).toBe(
      'Falcon Split is available - you have 2,640 of 2,500 RC. You can take it home today.',
    );
    expect(
      wishPushCopy({ ...base, kind: 'sale', have: 1_300, price: 200, was: 250, pct: 20 }),
    ).toMatchObject({
      title: 'Your wishlist item is on sale',
      body: 'Falcon Split is 20% off in Royal Gold: 200 RG (was 250). Today only.',
    });
  });
});
