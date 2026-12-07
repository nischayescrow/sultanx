import { WalletSource } from './types/wallet.type';
import {
  buildWeeklyIncome,
  paydayUnread,
  weekKeyOfDay,
  type IncomeDayRow,
} from './weekly-income';

// 2026-11-23 is a Monday (Riyadh payday); the week runs Mon 23 → Sun 29.
const MON = '2026-11-23';
const SUN = '2026-11-29';
const NEXT = new Date('2026-11-29T21:00:00.000Z'); // Mon 30 00:00 Riyadh

const row = (day: string, source: WalletSource, rc: number): IncomeDayRow => ({
  day,
  source,
  rc,
});

/** The ECO-02a board's Regular sample: 945/470/350/210/100 vs 900/450/350/200/100. */
const BOARD: IncomeDayRow[] = [
  row('2026-11-24', WalletSource.MATCH, 945),
  row('2026-11-25', WalletSource.MISSION, 470),
  row('2026-11-26', WalletSource.DAILY_BONUS, 350),
  row('2026-11-27', WalletSource.CLUB_CHALLENGE, 210),
  row('2026-11-28', WalletSource.MILESTONE, 100),
  row('2026-11-17', WalletSource.MATCH, 900),
  row('2026-11-18', WalletSource.MISSION, 450),
  row('2026-11-19', WalletSource.DAILY_BONUS, 350),
  row('2026-11-20', WalletSource.CLUB_CHALLENGE, 200),
  row('2026-11-21', WalletSource.MILESTONE, 100),
  row('2026-11-12', WalletSource.MATCH, 1_950),
  row('2026-11-03', WalletSource.MATCH, 1_900),
];

describe('M22 ECO-02 Weekly Income', () => {
  it('weeks start on Monday (Riyadh day keys)', () => {
    expect(weekKeyOfDay(MON)).toBe(MON);
    expect(weekKeyOfDay(SUN)).toBe(MON);
    expect(weekKeyOfDay('2026-11-30')).toBe('2026-11-30');
    expect(weekKeyOfDay('2026-11-22')).toBe('2026-11-16');
  });

  it('board sample: 2,075 vs 2,000 = +75 (+4 %), by source with change and share', () => {
    const v = buildWeeklyIncome(BOARD, SUN, '2026-01-10', NEXT);
    expect(v.week_key).toBe(MON);
    expect(v.first_week).toBe(false);
    expect(v.this_week).toEqual({ total: 2_075, days: 7, avg_per_day: 296 });
    expect(v.last_week).toEqual({ total: 2_000 });
    expect(v.change).toEqual({ rc: 75, pct: 4 });
    expect(v.sources.map((s) => [s.id, s.rc, s.change, s.share_pct])).toEqual([
      ['race_income', 945, 45, 46],
      ['contracts', 470, 20, 23],
      ['daily_bonus', 350, 0, 17],
      ['challenge_prizes', 210, 10, 10],
      ['milestone_rewards', 100, 0, 5],
      ['tournament_prizes', 0, 0, 0],
    ]);
    expect(v.weeks).toEqual([
      { week_key: '2026-11-02', total: 1_900 },
      { week_key: '2026-11-09', total: 1_950 },
      { week_key: '2026-11-16', total: 2_000 },
      { week_key: MON, total: 2_075 },
    ]);
    expect(v.next_payday_at).toBe(NEXT.toISOString());
  });

  it('fake-clock Monday payday: this week starts at 0, last week is the full statement', () => {
    const v = buildWeeklyIncome(
      BOARD.filter((r) => r.day < MON),
      MON,
      '2026-01-10',
      NEXT,
    );
    expect(v.this_week).toEqual({ total: 0, days: 1, avg_per_day: 0 });
    expect(v.last_week).toEqual({ total: 2_000 });
    expect(v.change).toEqual({ rc: -2_000, pct: -100 });
    expect(v.sources[0]).toMatchObject({ rc: 0, last_rc: 900, change: -900 });
  });

  it('first week (ECO-02b): no last week, no change, average over the days played', () => {
    const v = buildWeeklyIncome(
      [
        row('2026-11-28', WalletSource.MATCH, 270),
        row('2026-11-29', WalletSource.MISSION, 130),
      ],
      SUN,
      '2026-11-28',
      NEXT,
    );
    expect(v.first_week).toBe(true);
    expect(v.last_week).toBeNull();
    expect(v.change).toBeNull();
    expect(v.this_week).toEqual({ total: 400, days: 2, avg_per_day: 200 });
    expect(
      v.sources.every((s) => s.last_rc === null && s.change === null),
    ).toBe(true);
    expect(v.weeks).toEqual([{ week_key: MON, total: 400 }]);
  });

  it('only RC earned by playing counts: refunds and admin credits are not income', () => {
    const v = buildWeeklyIncome(
      [
        row('2026-11-24', WalletSource.MATCH, 28),
        row('2026-11-24', WalletSource.REFUND, 500),
        row('2026-11-24', WalletSource.ADMIN, 1_000),
        row('2026-11-24', WalletSource.CUP, 200),
      ],
      SUN,
      '2026-01-10',
      NEXT,
    );
    expect(v.this_week.total).toBe(228);
    expect(v.sources.find((s) => s.id === 'tournament_prizes')?.rc).toBe(200);
  });

  it('Live Events is its own 7th row, not Daily Bonus (Ashish M22 Q2)', () => {
    const v = buildWeeklyIncome(
      [
        row('2026-11-24', WalletSource.DAILY_BONUS, 150),
        row('2026-11-24', WalletSource.LIVE_EVENT, 100),
      ],
      SUN,
      '2026-01-10',
      NEXT,
    );
    expect(v.sources.find((s) => s.id === 'daily_bonus')?.rc).toBe(150);
    expect(v.sources.map((s) => s.id).at(-1)).toBe('live_events');
    expect(v.sources.find((s) => s.id === 'live_events')?.rc).toBe(100);
    expect(v.this_week.total).toBe(250);
  });

  it('updated board sample: +250 event RC → 2,325 vs 2,000 (+325, +16 %), 7 rows', () => {
    const v = buildWeeklyIncome(
      [...BOARD, row('2026-11-27', WalletSource.LIVE_EVENT, 250)],
      SUN,
      '2026-01-10',
      NEXT,
    );
    expect(v.this_week.total).toBe(2_325);
    expect(v.change).toEqual({ rc: 325, pct: 16 });
    expect(v.sources).toHaveLength(7);
    expect(v.sources[6]).toEqual({
      id: 'live_events',
      rc: 250,
      last_rc: 0,
      change: 250,
      share_pct: 11,
    });
  });

  it('Live Events is hidden in a week without event RC (even if last week had some)', () => {
    const v = buildWeeklyIncome(
      [...BOARD, row('2026-11-18', WalletSource.LIVE_EVENT, 80)],
      SUN,
      '2026-01-10',
      NEXT,
    );
    expect(v.sources.map((s) => s.id)).not.toContain('live_events');
    expect(v.sources).toHaveLength(6);
  });

  it('last week 0 → no percent change; weeks before the account are left out', () => {
    const v = buildWeeklyIncome(
      [row('2026-11-24', WalletSource.MATCH, 15)],
      SUN,
      '2026-11-20',
      NEXT,
    );
    expect(v.first_week).toBe(false);
    expect(v.last_week).toEqual({ total: 0 });
    expect(v.change).toBeNull();
    expect(v.weeks.map((w) => w.week_key)).toEqual(['2026-11-16', MON]);
  });

  describe('ECO-02c payday dot (Maulik §47)', () => {
    it('fake-clock Monday: last week paid → dot on until opened this week', () => {
      const rows = BOARD.filter((r) => r.day < MON);
      expect(
        buildWeeklyIncome(rows, MON, '2026-01-10', NEXT).payday_unread,
      ).toBe(true);
      expect(
        buildWeeklyIncome(rows, MON, '2026-01-10', NEXT, '2026-11-16')
          .payday_unread,
      ).toBe(true);
      expect(
        buildWeeklyIncome(rows, MON, '2026-01-10', NEXT, MON).payday_unread,
      ).toBe(false);
    });

    it('no dot when last week earned 0 RC or in the first week', () => {
      expect(paydayUnread(0, null, MON)).toBe(false);
      expect(paydayUnread(null, null, MON)).toBe(false);
      expect(paydayUnread(1, null, MON)).toBe(true);
    });
  });
});
