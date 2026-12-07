import {
  antiSnipe,
  auctionKindOf,
  checkMax,
  crownKindOf,
  gstWeekStart,
  nextMinBid,
  standing,
} from './auction-rules';

const t = (m: number) => new Date(Date.UTC(2026, 10, 22, 12, m));

describe('Crown auction rules (Number Plate Economy #13–#16, #31)', () => {
  it('BF29 #14: a single bidder pays the reserve; equal maxes → the earlier max wins at that amount (2-digit grid too)', () => {
    // 2-digit: reserve 500, +50 (#31)
    expect(
      standing([{ userId: 'solo', max: 4000, setAt: t(0) }], 500, 50).price,
    ).toBe(500);
    expect(
      standing(
        [
          { userId: 'late', max: 1500, setAt: t(9) },
          { userId: 'early', max: 1500, setAt: t(2) },
        ],
        500,
        50,
      ),
    ).toEqual({ leaderId: 'early', leaderMax: 1500, price: 1500 });
  });

  describe('standing (Max bid)', () => {
    it('no bids: no leader, no price', () => {
      expect(standing([], 1000, 100)).toEqual({
        leaderId: null,
        leaderMax: 0,
        price: 0,
      });
    });

    it('one bidder holds the opening bid whatever their max', () => {
      expect(
        standing([{ userId: 'a', max: 3000, setAt: t(0) }], 1000, 100),
      ).toEqual({
        leaderId: 'a',
        leaderMax: 3000,
        price: 1000,
      });
    });

    it('the highest max leads at one step above the second-highest max', () => {
      const s = standing(
        [
          { userId: 'a', max: 3000, setAt: t(0) },
          { userId: 'b', max: 1500, setAt: t(1) },
        ],
        1000,
        100,
      );
      expect(s).toEqual({ leaderId: 'a', leaderMax: 3000, price: 1600 });
    });

    it('the price never passes the leader’s max', () => {
      const s = standing(
        [
          { userId: 'a', max: 3000, setAt: t(0) },
          { userId: 'b', max: 2950, setAt: t(1) },
        ],
        500,
        50,
      );
      expect(s.price).toBe(3000);
    });

    it('equal maxes: the earlier max leads at that max', () => {
      const s = standing(
        [
          { userId: 'b', max: 2000, setAt: t(5) },
          { userId: 'a', max: 2000, setAt: t(1) },
        ],
        1000,
        100,
      );
      expect(s).toEqual({ leaderId: 'a', leaderMax: 2000, price: 2000 });
    });

    it('the winner pays the second-highest max + 1 step (worked example)', () => {
      const s = standing(
        [
          { userId: 'a', max: 5000, setAt: t(0) },
          { userId: 'b', max: 3000, setAt: t(1) },
          { userId: 'c', max: 1200, setAt: t(2) },
        ],
        1000,
        100,
      );
      expect(s).toEqual({ leaderId: 'a', leaderMax: 5000, price: 3100 });
    });
  });

  describe('checkMax', () => {
    const base = {
      ownMax: 0,
      isLeader: false,
      price: 0,
      hasLeader: false,
      opening: 1000,
      step: 100,
    };

    it('first bid: at least the opening bid, on the step grid', () => {
      expect(checkMax({ ...base, max: 1000 })).toBeNull();
      expect(checkMax({ ...base, max: 900 })).toBe('BID_TOO_LOW');
      expect(checkMax({ ...base, max: 1050 })).toBe('BID_OFF_STEP');
      expect(checkMax({ ...base, max: 1000.5 })).toBe('BID_NOT_WHOLE');
    });

    it('with a leader: at least price + 1 step', () => {
      const s = { ...base, price: 1600, hasLeader: true };
      expect(checkMax({ ...s, max: 1600 })).toBe('BID_TOO_LOW');
      expect(checkMax({ ...s, max: 1700 })).toBeNull();
    });

    it('the leader may only raise their own max', () => {
      const s = {
        ...base,
        price: 1600,
        hasLeader: true,
        isLeader: true,
        ownMax: 3000,
      };
      expect(checkMax({ ...s, max: 3000 })).toBe('MAX_NOT_RAISED');
      expect(checkMax({ ...s, max: 2000 })).toBe('MAX_NOT_RAISED');
      expect(checkMax({ ...s, max: 3100 })).toBeNull();
    });

    it('2-digit grid: reserve 500, +50', () => {
      const s = { ...base, opening: 500, step: 50 };
      expect(checkMax({ ...s, max: 550 })).toBeNull();
      expect(checkMax({ ...s, max: 525 })).toBe('BID_OFF_STEP');
    });
  });

  it('crownKindOf: the #10 Crown list groups the app labels', () => {
    expect(crownKindOf('A', '7')).toBe('single');
    expect(crownKindOf('H', '44')).toBe('two_digit');
    expect(crownKindOf('B', '07')).toBe('two_digit');
    expect(crownKindOf('A', '1111')).toBe('quad');
    expect(crownKindOf('A', '786')).toBe('ramadan');
    expect(crownKindOf('A', '0001')).toBe('headline');
    expect(crownKindOf('A', '1000')).toBe('headline');
    expect(crownKindOf('', 'KING')).toBe('name');
  });

  it('nextMinBid: the opening bid, else price + step', () => {
    expect(nextMinBid(0, false, 1000, 100)).toBe(1000);
    expect(nextMinBid(1600, true, 1000, 100)).toBe(1700);
  });

  describe('anti-snipe (+2 min)', () => {
    const end = t(30);
    it('a bid in the last 2 minutes pushes the close back 2 minutes', () => {
      expect(antiSnipe(end, new Date(end.getTime() - 60_000), 120_000)).toEqual(
        new Date(end.getTime() + 120_000),
      );
    });
    it('an earlier bid does not', () => {
      expect(
        antiSnipe(end, new Date(end.getTime() - 121_000), 120_000),
      ).toBeNull();
    });
  });

  it('gstWeekStart: Monday 00:00 GST', () => {
    // Sunday 22 Nov 2026 12:00 UTC = 16:00 GST → week of Monday 16 Nov.
    expect(gstWeekStart(t(0)).toISOString()).toBe('2026-11-15T20:00:00.000Z');
    // Sunday 20:30 UTC = Monday 00:30 GST → the new week.
    expect(gstWeekStart(new Date('2026-11-22T20:30:00Z')).toISOString()).toBe(
      '2026-11-22T20:00:00.000Z',
    );
  });

  it('auctionKindOf: 2-digit rules except code A 10–99 (headline plates)', () => {
    expect(auctionKindOf('D', '77')).toBe('two_digit');
    expect(auctionKindOf('A', '77')).toBe('crown');
    expect(auctionKindOf('D', '7')).toBe('crown');
    expect(auctionKindOf('D', '07')).toBe('crown');
    expect(auctionKindOf('', 'SULTAN')).toBe('crown');
  });
});
