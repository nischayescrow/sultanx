import { MissionProgressStatus } from './types/mission.type';
import {
  computeSeasonMissionWindow,
  nextMissionResets,
  nextMissionWindowStatus,
} from './mission-window.util';

describe('computeSeasonMissionWindow', () => {
  it('returns day 1 week 1 on season start date', () => {
    const start = new Date('2026-01-01T08:00:00.000Z');
    const result = computeSeasonMissionWindow(
      {
        startDate: start,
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
        totalWeeks: 4,
      },
      now,
    );
    expect(result.currentDay).toBe(28);
    expect(result.currentWeek).toBe(4);
  });
});

describe('nextMissionWindowStatus', () => {
  it('keeps COMPLETED and CLAIMED while the mission is in the window', () => {
    expect(
      nextMissionWindowStatus({
        status: MissionProgressStatus.COMPLETED,
        count: 5,
        target: 5,
        inWindow: true,
      }),
    ).toBeNull();
    expect(
      nextMissionWindowStatus({
        status: MissionProgressStatus.CLAIMED,
        count: 5,
        target: 5,
        inWindow: true,
      }),
    ).toBeNull();
  });

  it('reopens an expired row as COMPLETED when the count is already at the target', () => {
    expect(
      nextMissionWindowStatus({
        status: MissionProgressStatus.EXPIRED,
        count: 5,
        target: 5,
        inWindow: true,
      }),
    ).toBe(MissionProgressStatus.COMPLETED);
  });

  it('reopens an expired row as ACTIVE when the count is still short', () => {
    expect(
      nextMissionWindowStatus({
        status: MissionProgressStatus.EXPIRED,
        count: 2,
        target: 5,
        inWindow: true,
      }),
    ).toBe(MissionProgressStatus.ACTIVE);
  });

  it('expires ACTIVE and COMPLETED outside the window and leaves CLAIMED', () => {
    expect(
      nextMissionWindowStatus({
        status: MissionProgressStatus.ACTIVE,
        count: 1,
        target: 5,
        inWindow: false,
      }),
    ).toBe(MissionProgressStatus.EXPIRED);
    expect(
      nextMissionWindowStatus({
        status: MissionProgressStatus.COMPLETED,
        count: 5,
        target: 5,
        inWindow: false,
      }),
    ).toBe(MissionProgressStatus.EXPIRED);
    expect(
      nextMissionWindowStatus({
        status: MissionProgressStatus.CLAIMED,
        count: 5,
        target: 5,
        inWindow: false,
      }),
    ).toBeNull();
  });
});

describe('nextMissionResets (M14 PRG-12 countdown, Asia/Riyadh)', () => {
  const season = {
    // Season day 1 = 2026-11-01 in Riyadh (2026-10-31 21:00Z).
    startDate: new Date('2026-10-31T22:00:00.000Z'),
    totalWeeks: 8,
  };

  it('daily reset is the next Riyadh midnight (21:00Z)', () => {
    const r = nextMissionResets(season, new Date('2026-11-04T10:00:00.000Z'));
    expect(r.daily.toISOString()).toBe('2026-11-04T21:00:00.000Z');
  });

  it('just after Riyadh midnight the next reset is a day later', () => {
    const r = nextMissionResets(season, new Date('2026-11-04T21:30:00.000Z'));
    expect(r.daily.toISOString()).toBe('2026-11-05T21:00:00.000Z');
  });

  it('weekly reset ends the current mission week (day 1 + 7)', () => {
    const r = nextMissionResets(season, new Date('2026-11-04T10:00:00.000Z'));
    expect(r.weekly.toISOString()).toBe('2026-11-07T21:00:00.000Z');
    const wk2 = nextMissionResets(season, new Date('2026-11-09T10:00:00.000Z'));
    expect(wk2.weekly.toISOString()).toBe('2026-11-14T21:00:00.000Z');
  });
});
