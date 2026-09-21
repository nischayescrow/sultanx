import { computeSeasonMissionWindow } from './mission-window.util';

describe('computeSeasonMissionWindow', () => {
  it('returns day 1 week 1 on season start date', () => {
    const start = new Date('2026-01-01T08:00:00.000Z');
    const result = computeSeasonMissionWindow(
      {
        startDate: start,
        timezone: 'UTC',
        weekDurationDays: 7,
        totalWeeks: 8,
      },
      start,
    );
    expect(result).toEqual({ currentDay: 1, currentWeek: 1 });
  });

  it('maps day 8 to week 2', () => {
    const start = new Date('2026-01-01T12:00:00.000Z');
    const now = new Date('2026-01-08T12:00:00.000Z');
    const result = computeSeasonMissionWindow(
      {
        startDate: start,
        timezone: 'UTC',
        weekDurationDays: 7,
        totalWeeks: 8,
      },
      now,
    );
    expect(result.currentDay).toBe(8);
    expect(result.currentWeek).toBe(2);
  });

  it('clamps to max season days', () => {
    const start = new Date('2026-01-01T12:00:00.000Z');
    const now = new Date('2027-01-01T12:00:00.000Z');
    const result = computeSeasonMissionWindow(
      {
        startDate: start,
        timezone: 'UTC',
        weekDurationDays: 7,
        totalWeeks: 4,
      },
      now,
    );
    expect(result.currentDay).toBe(28);
    expect(result.currentWeek).toBe(4);
  });
});
