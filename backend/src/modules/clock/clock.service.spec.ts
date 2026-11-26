import { ClockService } from './clock.service';
import { monthsBetween } from './clock.util';
import { SEASON_CALENDAR_DEFAULTS } from '@/modules/config/keys/season-calendar.schema';

describe('ClockService (Asia/Riyadh)', () => {
  const clock = new ClockService();

  it('rolls the day at 00:00 Riyadh (21:00 UTC), not at UTC midnight', () => {
    expect(clock.dayKey(new Date('2026-10-17T20:59:59.999Z'))).toBe(
      '2026-10-17',
    );
    expect(clock.dayKey(new Date('2026-10-17T21:00:00.000Z'))).toBe(
      '2026-10-18',
    );
    expect(clock.dayKey(new Date('2026-10-17T23:30:00.000Z'))).toBe(
      '2026-10-18',
    );
  });

  it('returns day boundaries as UTC instants', () => {
    const at = new Date('2026-10-17T12:00:00.000Z');
    expect(clock.startOfDay(at).toISOString()).toBe('2026-10-16T21:00:00.000Z');
    expect(clock.startOfNextDay(at).toISOString()).toBe(
      '2026-10-17T21:00:00.000Z',
    );
  });

  it('starts the week on Monday 00:00 Riyadh', () => {
    // 2026-10-19 is a Monday.
    expect(clock.weekKey(new Date('2026-10-18T20:59:59.000Z'))).toBe(
      '2026-10-12',
    );
    expect(clock.weekKey(new Date('2026-10-18T21:00:00.000Z'))).toBe(
      '2026-10-19',
    );
    expect(
      clock.startOfWeek(new Date('2026-10-22T10:00:00.000Z')).toISOString(),
    ).toBe('2026-10-18T21:00:00.000Z');
    // Sunday still belongs to the week that started the previous Monday.
    expect(clock.weekKey(new Date('2026-10-25T12:00:00.000Z'))).toBe(
      '2026-10-19',
    );
  });

  it('rolls the month at 00:00 Riyadh on the 1st', () => {
    expect(clock.monthKey(new Date('2026-10-31T20:59:59.000Z'))).toBe(
      '2026-10',
    );
    expect(clock.monthKey(new Date('2026-10-31T21:00:00.000Z'))).toBe(
      '2026-11',
    );
    expect(
      clock
        .startOfNextMonth(new Date('2027-02-15T00:00:00.000Z'))
        .toISOString(),
    ).toBe('2027-02-28T21:00:00.000Z');
    expect(
      clock.startOfMonth(new Date('2027-03-01T00:00:00.000Z')).toISOString(),
    ).toBe('2027-02-28T21:00:00.000Z');
  });

  describe('season calendar (B8)', () => {
    const seasons = SEASON_CALENDAR_DEFAULTS.seasons;

    it('S1 is January 2027 only (soft launch); season 0 before it', () => {
      expect(
        clock.seasonIndex(seasons, new Date('2026-12-31T20:59:59.999Z')),
      ).toBe(0);
      expect(
        clock.seasonAt(seasons, new Date('2026-12-31T20:59:59.999Z')),
      ).toBeNull();
      expect(
        clock.seasonIndex(seasons, new Date('2026-12-31T21:00:00.000Z')),
      ).toBe(1);
      expect(
        clock.seasonAt(seasons, new Date('2027-01-15T12:00:00.000Z')),
      ).toEqual({ id: 1, start: '2027-01', months: 1, passes: 1 });
    });

    it('rolls S1 → Ramadan season at Feb 1 00:00 Riyadh (Jan 31 21:00 UTC)', () => {
      expect(
        clock.seasonIndex(seasons, new Date('2027-01-31T20:59:59.999Z')),
      ).toBe(1);
      expect(
        clock.seasonIndex(seasons, new Date('2027-01-31T21:00:00.000Z')),
      ).toBe(2);
      expect(
        clock.seasonAt(seasons, new Date('2027-01-31T21:00:00.000Z')),
      ).toEqual({
        id: 2,
        start: '2027-02',
        months: 2,
        passes: 2,
        name: { en: 'Ramadan season', ar: null },
      });
      // Still the Ramadan season on the last second of March.
      expect(
        clock.seasonIndex(seasons, new Date('2027-03-31T20:59:59.999Z')),
      ).toBe(2);
    });

    it('repeats the last season length after the list', () => {
      expect(
        clock.seasonAt(seasons, new Date('2027-03-31T21:00:00.000Z')),
      ).toEqual({ id: 3, start: '2027-04', months: 2, passes: 2 });
      expect(
        clock.seasonAt(seasons, new Date('2027-05-31T21:00:00.000Z')),
      ).toEqual({ id: 4, start: '2027-06', months: 2, passes: 2 });
      expect(
        clock.seasonIndex(seasons, new Date('2027-12-15T00:00:00.000Z')),
      ).toBe(7);
    });

    it('gives season bounds as [start, end) instants', () => {
      const s1 = clock.seasonBounds(1, seasons);
      expect(s1.start.toISOString()).toBe('2026-12-31T21:00:00.000Z');
      expect(s1.end.toISOString()).toBe('2027-01-31T21:00:00.000Z');
      const s2 = clock.seasonBounds(2, seasons);
      expect(s2.start.toISOString()).toBe('2027-01-31T21:00:00.000Z');
      expect(s2.end.toISOString()).toBe('2027-03-31T21:00:00.000Z');
      const s3 = clock.seasonBounds(3, seasons);
      expect(s3.start.toISOString()).toBe('2027-03-31T21:00:00.000Z');
      expect(s3.end.toISOString()).toBe('2027-05-31T21:00:00.000Z');
      expect(() => clock.seasonBounds(0, seasons)).toThrow();
    });
  });

  it('counts whole months between month keys', () => {
    expect(monthsBetween('2026-11', '2027-01')).toBe(2);
    expect(monthsBetween('2027-01', '2026-11')).toBe(-2);
    expect(() => monthsBetween('2026-13', '2027-01')).toThrow();
  });

  it('defaults to the server clock', () => {
    const fixed = new Date('2026-10-17T21:00:00.000Z');
    jest.spyOn(clock, 'now').mockReturnValue(fixed);
    expect(clock.dayKey()).toBe('2026-10-18');
    jest.restoreAllMocks();
  });
});
