import {
  NEVER,
  type ReaskInput,
  missionDone,
  nt003Due,
  nt003Target,
  nt003Window,
  nt006Pace,
  nt007Milestone,
  nt028Eligible,
  nt028Target,
  reaskBlock,
} from './notif-senders.rules';

/** BF25 senders: the GDD rules (Notifications › Catalog / Triggers / Permission). */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Mission week ends Fri 2027-01-08 00:00 Riyadh.
const RESET = new Date('2027-01-07T21:00:00Z');

describe('BF25 NT-003 send time (24 h before the weekly reset, 10:00–21:00 local)', () => {
  it('Riyadh: reset − 24 h is 00:00, so 10:00 local the day before the reset', () => {
    expect(nt003Target(RESET, 'Asia/Riyadh').toISOString()).toBe(
      '2027-01-07T07:00:00.000Z',
    );
    expect(nt003Window(RESET, 'Asia/Riyadh')).toBe(11 * HOUR); // until 21:00
  });

  it('Dubai: 10:00 Dubai on the day before the reset', () => {
    expect(nt003Target(RESET, 'Asia/Dubai').toISOString()).toBe(
      '2027-01-07T06:00:00.000Z',
    );
  });

  it('New York: reset − 24 h is 16:00 local, inside the window: sent then, until 21:00', () => {
    expect(nt003Target(RESET, 'America/New_York').toISOString()).toBe(
      '2027-01-06T21:00:00.000Z',
    );
    expect(nt003Window(RESET, 'America/New_York')).toBe(5 * HOUR);
  });

  it('never at or after the reset', () => {
    for (const zone of ['Etc/GMT-14', 'Etc/GMT+12', 'UTC', 'Asia/Kolkata']) {
      const t = nt003Target(RESET, zone);
      expect(t === NEVER || t < RESET).toBe(true);
      expect(t.getTime()).toBeGreaterThanOrEqual(RESET.getTime() - DAY);
    }
  });
});

describe('BF25 NT-003 audience and copy count', () => {
  const W = (missionId: number, week: number) => ({
    missionId,
    week,
    target: 10,
    difficulty: 'MEDIUM',
  });
  const weekly = [W(1, 1), W(2, 1), W(3, 2), W(4, 2), W(5, 2)];
  const p = (missionId: number, status: string, count = 0) => ({
    missionId,
    status,
    count,
  });

  it('done = COMPLETED, CLAIMED or the count at the target', () => {
    expect(missionDone(weekly[0], p(1, 'COMPLETED'))).toBe(true);
    expect(missionDone(weekly[0], p(1, 'CLAIMED'))).toBe(true);
    expect(missionDone(weekly[0], p(1, 'EXPIRED', 10))).toBe(true);
    expect(missionDone(weekly[0], p(1, 'ACTIVE', 9))).toBe(false);
    expect(missionDone(weekly[0])).toBe(false);
  });

  it('a weekly finished last week, 3 open this week: due with 3', () => {
    expect(
      nt003Due(weekly, 2, [p(1, 'CLAIMED')])?.map((m) => m.missionId),
    ).toEqual([3, 4, 5]);
  });

  it('a weekly finished this week, 2 open: due with 2', () => {
    expect(nt003Due(weekly, 2, [p(3, 'COMPLETED')])?.length).toBe(2);
  });

  it('only 1 open this week: not due (">=2 incomplete")', () => {
    expect(nt003Due(weekly, 2, [p(3, 'CLAIMED'), p(4, 'CLAIMED')])).toBeNull();
  });

  it('no weekly finished in the recent weeks: not in the audience', () => {
    expect(nt003Due(weekly, 2, [p(3, 'ACTIVE', 2)])).toBeNull();
    expect(nt003Due(weekly, 2, [])).toBeNull();
  });
});

describe('BF25 NT-006 pace (T30 path, >5 tiers behind)', () => {
  const start = new Date('2027-01-01T00:00:00+03:00');
  const end = new Date('2027-02-01T00:00:00+03:00'); // 31 days
  const mid = new Date(start.getTime() + 15.5 * DAY); // T30 path: tier 15

  it('6 behind: card with tiers a week to reach T30', () => {
    expect(nt006Pace(9, start, end, mid)).toEqual({
      tierNow: 9,
      tierTarget: 30,
      tiersPerWeek: 10, // ceil(21 × 7 / 15.5)
      expected: 15,
    });
  });

  it('5 behind or better: no card', () => {
    expect(nt006Pace(10, start, end, mid)).toBeNull();
    expect(nt006Pace(20, start, end, mid)).toBeNull();
  });

  it('skipped in the pass week 1, at T30 and after the end', () => {
    expect(
      nt006Pace(0, start, end, new Date(start.getTime() + 6 * DAY)),
    ).toBeNull();
    expect(nt006Pace(30, start, end, mid)).toBeNull();
    expect(nt006Pace(0, start, end, end)).toBeNull();
  });
});

describe('BF25 NT-007 milestone within 2 tiers (T3 / T20 / T30)', () => {
  it.each([
    [0, null],
    [1, 3],
    [2, 3],
    [3, null],
    [17, null],
    [18, 20],
    [19, 20],
    [20, null],
    [28, 30],
    [29, 30],
    [30, null],
  ])('tier %i → %p', (tier, m) => {
    expect(nt007Milestone(tier)).toBe(m);
  });
});

describe('BF25 NT-028 grace day 1, 12:00 local', () => {
  const graceStart = new Date('2027-02-01T00:00:00+03:00');

  it('Riyadh: 12:00 on grace day 1', () => {
    expect(nt028Target(graceStart, 'Asia/Riyadh').toISOString()).toBe(
      '2027-02-01T09:00:00.000Z',
    );
  });

  it('New York: the grace opens at 16:00 local, so 12:00 the next local day', () => {
    expect(nt028Target(graceStart, 'America/New_York').toISOString()).toBe(
      '2027-02-01T17:00:00.000Z',
    );
  });

  it('participants with 1 <= tier < 30 only', () => {
    expect(nt028Eligible(0)).toBe(false);
    expect(nt028Eligible(1)).toBe(true);
    expect(nt028Eligible(29)).toBe(true);
    expect(nt028Eligible(30)).toBe(false);
  });
});

describe('BF25 permission re-ask (30 d + a new value moment, max 2)', () => {
  const now = new Date('2027-03-10T12:00:00Z');
  const base: ReaskInput = {
    now,
    moment: 'first_auction_bid',
    permission: 'denied',
    firstAt: new Date(now.getTime() - 60_000),
    lastAskAt: new Date(now.getTime() - 31 * DAY),
    accountCreatedAt: new Date(now.getTime() - 60 * DAY),
    reasks: 0,
    momentsUsed: [],
  };

  it('denied, 31 d since the FTU-06 ask, first bid just placed: ask', () => {
    expect(reaskBlock(base)).toBeNull();
  });

  it('only when the permission is denied', () => {
    expect(reaskBlock({ ...base, permission: 'granted' })).toBe('not_denied');
  });

  it('30 d since the last ask, else since the account was made', () => {
    expect(
      reaskBlock({ ...base, lastAskAt: new Date(now.getTime() - 29 * DAY) }),
    ).toBe('too_soon');
    expect(
      reaskBlock({
        ...base,
        lastAskAt: null,
        accountCreatedAt: new Date(now.getTime() - 10 * DAY),
      }),
    ).toBe('too_soon');
    expect(reaskBlock({ ...base, lastAskAt: null })).toBeNull();
  });

  it('the moment must be the first (earliest bid / sub just now) and unused', () => {
    expect(
      reaskBlock({ ...base, firstAt: new Date(now.getTime() - 2 * DAY) }),
    ).toBe('not_first');
    expect(reaskBlock({ ...base, firstAt: null })).toBe('no_moment');
    expect(reaskBlock({ ...base, momentsUsed: ['first_auction_bid'] })).toBe(
      'moment_used',
    );
  });

  it('max 2 lifetime re-asks', () => {
    expect(reaskBlock({ ...base, reasks: 2 })).toBe('max_reasks');
  });
});
