import { MissionProgressStatus } from './types/mission.type';
import {
  computeSeasonMissionWindow,
  nextMissionWindowStatus,
} from './mission-window.util';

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
