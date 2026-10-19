import { ClockService } from './clock.service';
import { monthsBetween } from './clock.util';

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

  it('numbers 2-month seasons from the first season month', () => {
    const first = '2026-11';
    expect(clock.seasonIndex(first, new Date('2026-10-31T20:59:59.000Z'))).toBe(
      0,
    );
    expect(clock.seasonIndex(first, new Date('2026-10-31T21:00:00.000Z'))).toBe(
      1,
    );
    expect(clock.seasonIndex(first, new Date('2026-12-31T20:59:59.000Z'))).toBe(
      1,
    );
    expect(clock.seasonIndex(first, new Date('2026-12-31T21:00:00.000Z'))).toBe(
      2,
    );
    expect(clock.seasonIndex(first, new Date('2027-10-15T00:00:00.000Z'))).toBe(
      6,
    );
  });

  it('gives season bounds as [start, end) instants', () => {
    const { start, end } = clock.seasonBounds(2, '2026-11');
    expect(start.toISOString()).toBe('2026-12-31T21:00:00.000Z');
    expect(end.toISOString()).toBe('2027-02-28T21:00:00.000Z');
    expect(() => clock.seasonBounds(0, '2026-11')).toThrow();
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
