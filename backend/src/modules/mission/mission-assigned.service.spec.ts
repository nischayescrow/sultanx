import {
  MISSION_ASSIGNED_TTL_MS,
  MissionAssignedService,
} from './mission-assigned.service';
import { MissionDifficulty } from './types/mission.type';

/** BF16 (Maulik §86): EV-010 `assigned` once per Captain / mission / day. */
describe('MissionAssignedService.noteDailyShown', () => {
  const USER = '64b000000000000000000001';
  // Mission day 2027-01-16 (Riyadh) starts at 2027-01-15T21:00Z.
  const DAY = new Date('2027-01-15T21:00:00Z');
  const NEXT_DAY = new Date('2027-01-16T21:00:00Z');
  const ARM = {
    variant: 'B',
    value: {} as never,
  };
  const MISSIONS = [
    { missionId: 101, difficulty: MissionDifficulty.EASY, rc: 15 },
    { missionId: 102, difficulty: MissionDifficulty.MEDIUM, rc: 25 },
    { missionId: 103, difficulty: MissionDifficulty.HARD, rc: 35 },
  ];

  function make(opts: { hooks?: boolean; redisDown?: boolean } = {}) {
    const keys = new Set<string>();
    const redis = {
      tryLock: jest.fn(async (key: string, _t: string, ttl: number) => {
        if (opts.redisDown) throw new Error('down');
        expect(ttl).toBe(MISSION_ASSIGNED_TTL_MS);
        if (keys.has(key)) return false;
        keys.add(key);
        return true;
      }),
    };
    const analytics = { emit: jest.fn() };
    const hooks = { exposeMissionAssigned: jest.fn(async () => true) };
    const svc = new MissionAssignedService(
      redis as never,
      analytics as never,
      opts.hooks === false ? undefined : (hooks as never),
    );
    return { svc, redis, analytics, hooks, keys };
  }

  it('first show of the day: EV-010 assigned per daily mission, then the EX-007 exposure', async () => {
    const t = make();
    const sent = await t.svc.noteDailyShown(USER, DAY, MISSIONS, ARM);
    expect(sent).toEqual([101, 102, 103]);
    expect(t.analytics.emit.mock.calls.map((c) => c[0])).toEqual([
      {
        name: 'mission_event',
        userId: USER,
        params: {
          action: 'assigned',
          mission_id: '101',
          cadence: 'daily',
          difficulty: 'e',
          rc: 15,
        },
      },
      expect.objectContaining({
        params: expect.objectContaining({
          mission_id: '102',
          difficulty: 'm',
          rc: 25,
        }),
      }),
      expect.objectContaining({
        params: expect.objectContaining({
          mission_id: '103',
          difficulty: 'h',
          rc: 35,
        }),
      }),
    ]);
    expect(t.hooks.exposeMissionAssigned).toHaveBeenCalledWith(USER, 'B');
    expect([...t.keys]).toContain(
      'mission_assigned:' + USER + ':2027-01-16:101',
    );
  });

  it('once per day: a second show the same day sends nothing and exposes nothing', async () => {
    const t = make();
    await t.svc.noteDailyShown(USER, DAY, MISSIONS, ARM);
    t.analytics.emit.mockClear();
    t.hooks.exposeMissionAssigned.mockClear();
    expect(await t.svc.noteDailyShown(USER, DAY, MISSIONS, ARM)).toEqual([]);
    expect(t.analytics.emit).not.toHaveBeenCalled();
    expect(t.hooks.exposeMissionAssigned).not.toHaveBeenCalled();
  });

  it('a mission added later the same day is sent once; the next day sends again', async () => {
    const t = make();
    await t.svc.noteDailyShown(USER, DAY, MISSIONS.slice(0, 2), ARM);
    expect(await t.svc.noteDailyShown(USER, DAY, MISSIONS, ARM)).toEqual([103]);
    expect(await t.svc.noteDailyShown(USER, NEXT_DAY, MISSIONS, ARM)).toEqual([
      101, 102, 103,
    ]);
  });

  it('another Captain on the same day gets their own events', async () => {
    const t = make();
    await t.svc.noteDailyShown(USER, DAY, MISSIONS, null);
    const other = '64b000000000000000000002';
    expect(await t.svc.noteDailyShown(other, DAY, MISSIONS, null)).toEqual([
      101, 102, 103,
    ]);
  });

  it('outside EX-007 (no arm): events sent, no exposure', async () => {
    const t = make();
    await t.svc.noteDailyShown(USER, DAY, MISSIONS, null);
    expect(t.analytics.emit).toHaveBeenCalledTimes(3);
    expect(t.hooks.exposeMissionAssigned).not.toHaveBeenCalled();
  });

  it('no daily missions: nothing sent, no exposure', async () => {
    const t = make();
    expect(await t.svc.noteDailyShown(USER, DAY, [], ARM)).toEqual([]);
    expect(t.hooks.exposeMissionAssigned).not.toHaveBeenCalled();
  });

  it('a guard failure sends nothing (never a double) and does not throw', async () => {
    const t = make({ redisDown: true });
    jest
      .spyOn(
        (t.svc as unknown as { logger: { warn: () => void } }).logger,
        'warn',
      )
      .mockImplementation(() => undefined);
    expect(await t.svc.noteDailyShown(USER, DAY, MISSIONS, ARM)).toEqual([]);
    expect(t.analytics.emit).not.toHaveBeenCalled();
    expect(t.hooks.exposeMissionAssigned).not.toHaveBeenCalled();
  });

  it('without the A/B hooks the events still go out', async () => {
    const t = make({ hooks: false });
    expect(await t.svc.noteDailyShown(USER, DAY, MISSIONS, ARM)).toHaveLength(
      3,
    );
  });
});
