import {
  MissionProgressStatus,
  MissionTaskType,
  MissionType,
} from './types/mission.type';
import { MissionBoardService } from './mission-board.service';
import {
  capBoardWindow,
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

  // BF53 · QA TC-290 (Mission Machine R17 / R18): the board turns every
  // Riyadh day; a pass runs one calendar month, days 29–31 repeat week 4.
  const riyadh = (day: string, hh = 12) =>
    new Date(`${day}T${String(hh).padStart(2, '0')}:00:00+03:00`);
  const at = (
    season: { startDate: Date; totalWeeks: number },
    day: string,
    hh?: number,
  ) => computeSeasonMissionWindow(season, riyadh(day, hh));

  it('TC-290: a season past its last board day keeps turning (no frozen day 28)', () => {
    // 1-pass season (28-day board) still running in its second month
    const s = { startDate: riyadh('2026-11-01', 0), totalWeeks: 4 };
    expect(at(s, '2026-11-28')).toEqual({ currentDay: 28, currentWeek: 4 });
    expect(at(s, '2026-12-11')).toEqual({ currentDay: 11, currentWeek: 2 });
    expect(at(s, '2026-12-12')).toEqual({ currentDay: 12, currentWeek: 2 });
    // the day turns at 00:00 Riyadh (21:00Z), not on the phone's clock
    expect(
      computeSeasonMissionWindow(s, new Date('2026-12-11T20:59:59.000Z')),
    ).toEqual({ currentDay: 11, currentWeek: 2 });
    expect(
      computeSeasonMissionWindow(s, new Date('2026-12-11T21:00:00.000Z')),
    ).toEqual({ currentDay: 12, currentWeek: 2 });
  });

  it('R17: days 29–31 of a pass month repeat the week-4 board (Season 1, Jan 2027)', () => {
    const s1 = { startDate: riyadh('2027-01-01', 0), totalWeeks: 4 };
    expect(at(s1, '2027-01-28')).toEqual({ currentDay: 28, currentWeek: 4 });
    expect(at(s1, '2027-01-29')).toEqual({ currentDay: 22, currentWeek: 4 });
    expect(at(s1, '2027-01-31')).toEqual({ currentDay: 24, currentWeek: 4 });
  });

  it('R17 / R15: the Ramadan season runs BP1 in February and BP2 (days 29–56) in March', () => {
    const ramadan = {
      startDate: new Date('2027-01-31T21:00:00.000Z'),
      totalWeeks: 8,
    };
    expect(at(ramadan, '2027-02-01')).toEqual({
      currentDay: 1,
      currentWeek: 1,
    });
    expect(at(ramadan, '2027-02-28')).toEqual({
      currentDay: 28,
      currentWeek: 4,
    });
    expect(at(ramadan, '2027-03-01')).toEqual({
      currentDay: 29,
      currentWeek: 5,
    });
    expect(at(ramadan, '2027-03-28')).toEqual({
      currentDay: 56,
      currentWeek: 8,
    });
    // the season's last 3 days repeat BP2 week 4 (days 50–52), not day 56 x 4
    expect(at(ramadan, '2027-03-29')).toEqual({
      currentDay: 50,
      currentWeek: 8,
    });
    expect(at(ramadan, '2027-03-31')).toEqual({
      currentDay: 52,
      currentWeek: 8,
    });
  });

  it('before the season starts it shows day 1', () => {
    const s = { startDate: riyadh('2027-01-01', 0), totalWeeks: 4 };
    expect(at(s, '2026-12-20')).toEqual({ currentDay: 1, currentWeek: 1 });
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

  it('R17: week 4 runs to the end of the pass month (Jan 2027: 22–31)', () => {
    const s1 = {
      startDate: new Date('2026-12-31T21:00:00.000Z'),
      totalWeeks: 4,
    };
    const w3 = nextMissionResets(s1, new Date('2027-01-20T10:00:00.000Z'));
    expect(w3.weekly.toISOString()).toBe('2027-01-21T21:00:00.000Z');
    const w4 = nextMissionResets(s1, new Date('2027-01-23T10:00:00.000Z'));
    expect(w4.weekly.toISOString()).toBe('2027-01-31T21:00:00.000Z');
    const repeat = nextMissionResets(s1, new Date('2027-01-30T10:00:00.000Z'));
    expect(repeat.weekly.toISOString()).toBe('2027-01-31T21:00:00.000Z');
  });

  it('weekly reset ends the current mission week (day 1 + 7)', () => {
    const r = nextMissionResets(season, new Date('2026-11-04T10:00:00.000Z'));
    expect(r.weekly.toISOString()).toBe('2026-11-07T21:00:00.000Z');
    const wk2 = nextMissionResets(season, new Date('2026-11-09T10:00:00.000Z'));
    expect(wk2.weekly.toISOString()).toBe('2026-11-14T21:00:00.000Z');
  });
});

describe('BF53 · TC-268 / TC-908: a board day holds 2 daily, a week 6 weekly (Mission Machine KP1)', () => {
  const row = (missionId: number, type: MissionType, n: number) => ({
    missionId,
    type,
    day: type === MissionType.DAILY ? n : null,
    week: type === MissionType.WEEKLY ? n : null,
    taskType: MissionTaskType.SR3,
    target: 1000,
  });
  // week 4 with a 7th weekly row (the dev catalog), day 22 with a 3rd daily
  const catalog = [
    ...[41, 42, 43, 44, 45, 46, 47].map((id) => row(id, MissionType.WEEKLY, 4)),
    row(9, MissionType.WEEKLY, 3),
    row(122, MissionType.DAILY, 22),
    row(121, MissionType.DAILY, 22),
    row(123, MissionType.DAILY, 22),
    row(130, MissionType.DAILY, 23),
  ];

  it('rows past the slots are left off; the lowest mission ids keep them', () => {
    const { kept, dropped } = capBoardWindow(catalog, 22, 4);
    expect(dropped.map((m) => m.missionId)).toEqual([47, 123]);
    expect(kept).toHaveLength(catalog.length - 2);
    // rows outside today's window are untouched
    expect(kept.map((m) => m.missionId)).toEqual(
      expect.arrayContaining([9, 130]),
    );
  });

  it('a board within its slots is unchanged', () => {
    const ok = catalog.filter((m) => m.missionId !== 47 && m.missionId !== 123);
    expect(capBoardWindow(ok, 22, 4)).toEqual({ kept: ok, dropped: [] });
  });

  it('the board, its progress and its rewards never see the extra rows', async () => {
    const inserted: number[] = [];
    const missionService = {
      findBySeasonId: jest.fn().mockResolvedValue({ data: catalog }),
    };
    const progressService = {
      findByUserAndSeasonOrNull: jest.fn().mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        userId: 'u1',
        seasonId: 1,
        progress: [],
      }),
      upsertProgressItem: jest.fn(
        (_id: string, item: { missionId: number }) => {
          inserted.push(item.missionId);
          return Promise.resolve(null);
        },
      ),
    };
    const board = new MissionBoardService(
      missionService as never,
      progressService as never,
      ...(Array(7).fill(undefined) as [
        never,
        never,
        never,
        never,
        never,
        never,
        never,
      ]),
    );
    const { catalog: seen } = await board.syncActiveWindow('u1', 1, 22, 4);
    expect(seen.map((m) => m.missionId)).not.toEqual(
      expect.arrayContaining([47]),
    );
    expect(seen.map((m) => m.missionId)).not.toEqual(
      expect.arrayContaining([123]),
    );
    expect(inserted.sort((a, b) => a - b)).toEqual([
      41, 42, 43, 44, 45, 46, 121, 122,
    ]);
  });
});

describe("Training Exit delay: a new Captain's first window sync", () => {
  const row = (missionId: number, type: MissionType, n: number) => ({
    missionId,
    type,
    day: type === MissionType.DAILY ? n : null,
    week: type === MissionType.WEEKLY ? n : null,
    taskType: MissionTaskType.SR3,
    target: 1000,
  });
  // a season's catalog: 2 daily a day for 40 days + 6 weekly a week for 8
  // weeks, less daily 20 (day 10 keeps a slot for the row added later)
  const catalog = [
    ...Array.from({ length: 80 }, (_, i) =>
      row(1 + i, MissionType.DAILY, 1 + Math.floor(i / 2)),
    ).filter((m) => m.missionId !== 20),
    ...Array.from({ length: 48 }, (_, i) =>
      row(200 + i, MissionType.WEEKLY, 1 + Math.floor(i / 6)),
    ),
    row(999, MissionType.DAILY, 10), // added to the catalog after the seed
  ];
  // ensureForUser seeds every row ACTIVE, except the one added later
  const seeded = catalog
    .filter((m) => m.missionId !== 999)
    .map((m) => ({
      missionId: m.missionId,
      type: m.type,
      count: 0,
      stateCount: 0,
      status: MissionProgressStatus.ACTIVE,
    }));

  const make = () => {
    const saved = {
      _id: '507f1f77bcf86cd799439011',
      userId: 'u1',
      seasonId: 1,
      progress: seeded,
      toObject: () => ({ final: true }),
    };
    const progressService = {
      findByUserAndSeasonOrNull: jest.fn().mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        userId: 'u1',
        seasonId: 1,
        progress: seeded,
      }),
      upsertProgressItem: jest.fn().mockResolvedValue(saved),
      updateProgressItemStatuses: jest.fn().mockResolvedValue(saved),
      updateProgressItemStatus: jest.fn(),
      writeThrough: jest.fn().mockResolvedValue(undefined),
    };
    const board = new MissionBoardService(
      {
        findBySeasonId: jest.fn().mockResolvedValue({ data: catalog }),
      } as never,
      progressService as never,
      ...(Array(7).fill(undefined) as [
        never,
        never,
        never,
        never,
        never,
        never,
        never,
      ]),
    );
    return { board, progressService };
  };

  it('expires every row outside the window in one write, with one cache write-through', async () => {
    const { board, progressService } = make();
    // day 10, week 2: daily 19 and weeklies 206-211 stay ACTIVE
    const { progress } = await board.syncActiveWindow('u1', 1, 10, 2);

    expect(progressService.updateProgressItemStatus).not.toHaveBeenCalled();
    expect(progressService.updateProgressItemStatuses).toHaveBeenCalledTimes(1);
    const [id, rows, opts] =
      progressService.updateProgressItemStatuses.mock.calls[0];
    expect(id).toBe('507f1f77bcf86cd799439011');
    expect(opts).toEqual({ writeThrough: false });
    expect(rows).toHaveLength(127 - 7);
    expect(
      rows.every(
        (r: { status: MissionProgressStatus; expectedStatuses: string[] }) =>
          r.status === MissionProgressStatus.EXPIRED &&
          r.expectedStatuses.join() ===
            [
              MissionProgressStatus.ACTIVE,
              MissionProgressStatus.COMPLETED,
            ].join(),
      ),
    ).toBe(true);
    const expired = new Set(
      rows.map((r: { missionId: number }) => r.missionId),
    );
    for (const kept of [19, 206, 207, 208, 209, 210, 211]) {
      expect(expired.has(kept)).toBe(false);
    }

    // the row added after the seed is inserted, without its own write-through
    expect(progressService.upsertProgressItem).toHaveBeenCalledTimes(1);
    expect(progressService.upsertProgressItem.mock.calls[0][1].missionId).toBe(
      999,
    );
    expect(progressService.upsertProgressItem.mock.calls[0][2]).toEqual({
      writeThrough: false,
    });

    expect(progressService.writeThrough).toHaveBeenCalledTimes(1);
    expect(progress).toEqual({ final: true });
  });

  it('a later sync with nothing to change writes nothing', async () => {
    const { board, progressService } = make();
    progressService.findByUserAndSeasonOrNull.mockResolvedValue({
      _id: '507f1f77bcf86cd799439011',
      userId: 'u1',
      seasonId: 1,
      progress: [
        ...seeded.map((p) => ({
          ...p,
          status: [19, 206, 207, 208, 209, 210, 211].includes(p.missionId)
            ? MissionProgressStatus.ACTIVE
            : MissionProgressStatus.EXPIRED,
        })),
        {
          missionId: 999,
          type: MissionType.DAILY,
          count: 0,
          stateCount: 0,
          status: MissionProgressStatus.ACTIVE,
        },
      ],
    });
    await board.syncActiveWindow('u1', 1, 10, 2);
    expect(progressService.updateProgressItemStatuses).not.toHaveBeenCalled();
    expect(progressService.upsertProgressItem).not.toHaveBeenCalled();
    expect(progressService.writeThrough).not.toHaveBeenCalled();
  });
});
