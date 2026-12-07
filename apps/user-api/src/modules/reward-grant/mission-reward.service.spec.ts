import { ECONOMY_DEFAULTS } from '../config/keys/economy.schema';
import { MissionDifficulty, MissionType } from '../mission/types/mission.type';
import {
  missionDayStart,
  MissionRewardService,
} from './mission-reward.service';

/** BF16 EX-007: mission RC reads the Captain's daily row for the mission day. */
describe('MissionRewardService · BF16 EX-007', () => {
  const USER = '64b000000000000000000001';
  const T = ECONOMY_DEFAULTS.mission_rc_table;

  function make(arm: boolean) {
    const grants = {
      grant: jest.fn(async (p: { rc: { base: number } }) => ({
        created: true,
        rc: { granted: p.rc.base },
      })),
    };
    const hooks = {
      missionTable: jest.fn(async (_u: string, _d: Date, table: typeof T) =>
        arm
          ? {
              table: { ...table, daily: { easy: 15, medium: 25, hard: 35 } },
              arm: { variant: 'B', value: table },
            }
          : { table, arm: null },
      ),
    };
    const svc = new MissionRewardService(
      { get: jest.fn(async () => ECONOMY_DEFAULTS) } as never,
      grants as never,
      { emit: jest.fn() } as never,
      hooks as never,
    );
    return { svc, grants, hooks };
  }

  it('the daily window key is the Riyadh day start; weekly has none', () => {
    expect(
      missionDayStart({ type: MissionType.DAILY, windowKey: '2027-01-16' }),
    ).toEqual(new Date('2027-01-15T21:00:00Z'));
    expect(
      missionDayStart({ type: MissionType.WEEKLY, windowKey: '2027-W03' }),
    ).toBeNull();
    expect(
      missionDayStart({ type: MissionType.DAILY, windowKey: '2027-W03' }),
    ).toBeNull();
  });

  it('B pays medium daily 25 RC for that day; weekly and table-only reads stay live', async () => {
    const { svc, grants, hooks } = make(true);
    await svc.grantMissionRc(USER, {
      seasonId: 'BP1',
      missionId: 'D03-S2',
      type: MissionType.DAILY,
      difficulty: MissionDifficulty.MEDIUM,
      windowKey: '2027-01-16',
    });
    expect(hooks.missionTable).toHaveBeenCalledWith(
      USER,
      new Date('2027-01-15T21:00:00Z'),
      T,
    );
    expect(grants.grant.mock.calls[0][0].rc.base).toBe(25);

    expect(
      await svc.rcFor(MissionType.WEEKLY, MissionDifficulty.MEDIUM, {
        userId: USER,
        windowKey: '2027-W03',
      }),
    ).toBe(T.weekly.medium);
    expect(await svc.rcFor(MissionType.DAILY, MissionDifficulty.MEDIUM)).toBe(
      T.daily.medium,
    );
  });

  it('control / outside: the live 20', async () => {
    const { svc } = make(false);
    expect(
      await svc.rcFor(MissionType.DAILY, MissionDifficulty.MEDIUM, {
        userId: USER,
        windowKey: '2027-01-16',
      }),
    ).toBe(20);
  });
});
