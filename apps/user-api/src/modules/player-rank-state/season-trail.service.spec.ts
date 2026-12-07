import { Types } from 'mongoose';
import { ClockService } from '../clock/clock.service';
import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import { DAILY_REWARD_WEEKS_DEFAULTS } from '../config/keys/daily-reward-weeks.schema';
import type { SeasonTrailsConfig } from '../config/keys/season-trails.schema';
import type { ConfigTransitionGuard } from '../config/types/config.types';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RewardGrantItemStatus } from '../reward-grant/schemas/reward-grant.schema';
import {
  SEASON_TRAIL_LOCKED,
  SEASON_TRAIL_NOT_RANK_ONLY,
  SeasonTrailService,
} from './season-trail.service';

/** S1 = Jan 2027 (BF19), ends 2027-02-01 00:00 Riyadh (= 2027-01-31T21:00Z). */
const S1_END = new Date('2027-01-31T21:00:00.000Z');
const TRAILS_S1 = {
  season_id: 1,
  trails: {
    saqr: 'TRL-101',
    fursan: 'TRL-102',
    ameer: 'TRL-103',
    malik: 'TRL-104',
    sultan_x: 'TRL-105',
  },
};

function setup(
  trails: SeasonTrailsConfig = { seasons: [TRAILS_S1] },
  testIds: string[] = [],
) {
  let guard: ConfigTransitionGuard<'season_trails'> | null = null;
  const config = {
    get: jest.fn(async (key: string) =>
      key === 'season_calendar'
        ? SEASON_CALENDAR_DEFAULTS
        : key === 'season_trails'
          ? trails
          : key === 'daily_reward_weeks'
            ? DAILY_REWARD_WEEKS_DEFAULTS
            : undefined,
    ),
    registerGuard: jest.fn((_key: string, g: typeof guard) => (guard = g)),
  };
  const clock = new ClockService();
  const redis = {
    tryLock: jest.fn(async () => true),
    unlock: jest.fn(async () => true),
  };
  // Season 1 peaks: Salik is filtered out by the query (peak ≥ Saqr).
  const states = [
    { userId: 'u-saqr', peak: PlayerRankNo.SAQR },
    { userId: 'u-malik', peak: PlayerRankNo.MALIK },
    { userId: 'u-sx', peak: PlayerRankNo.SULTAN_X },
  ].map((s) => ({
    _id: new Types.ObjectId(),
    userId: s.userId,
    peakRankThisSeason: s.peak,
  }));
  const rankStates = {
    listSeasonPeaks: jest.fn(
      async (o: { afterId?: string; limit: number }) => {
        const start = o.afterId
          ? states.findIndex((s) => String(s._id) === o.afterId) + 1
          : 0;
        return states.slice(start, start + o.limit);
      },
    ),
  };
  const granted = new Map<string, string>();
  const rankRewards = {
    grantSeasonTrail: jest.fn(
      async (
        userId: string,
        season: typeof TRAILS_S1,
        peak: PlayerRankNo,
      ) => {
        const tint = {
          [PlayerRankNo.SAQR]: 'saqr',
          [PlayerRankNo.MALIK]: 'malik',
          [PlayerRankNo.SULTAN_X]: 'sultan_x',
        }[peak as 5 | 2 | 1] as keyof typeof TRAILS_S1.trails;
        granted.set(userId, season.trails[tint]);
        return {
          item: {
            itemCode: season.trails[tint],
            status: RewardGrantItemStatus.PENDING_CATALOG,
          },
        };
      },
    ),
  };
  let run: Record<string, unknown> | null = null;
  const grants = {
    findSeasonRun: jest.fn(async () => run),
    startSeasonRun: jest.fn(async (seasonId: number) => {
      run = run ?? { seasonId, status: 'running' };
      return run;
    }),
    finishSeasonRun: jest.fn(async (seasonId: number, counts: object) => {
      run = { seasonId, status: 'done', ...counts };
      return run;
    }),
  };
  const service = new SeasonTrailService(
    config as never,
    clock,
    redis as never,
    rankStates as never,
    rankRewards as never,
    grants as never,
    {
      testIdsIn: jest.fn(
        async (ids: string[]) => new Set(ids.filter((id) => testIds.includes(id))),
      ),
    } as never,
  );
  service.onModuleInit();
  return {
    service,
    clock,
    granted,
    rankRewards,
    grants,
    guard: () => guard!,
    setRun: (r: Record<string, unknown> | null) => (run = r),
  };
}

describe('SeasonTrailService (Rank Rewards R4, MF5)', () => {
  it('does nothing before the season ends', async () => {
    const t = setup();
    const r = await t.service.runSeasonEnd(1, new Date(S1_END.getTime() - 1));
    expect(r).toMatchObject({ seasonId: 1, status: 'not_ended' });
    expect(t.rankRewards.grantSeasonTrail).not.toHaveBeenCalled();
  });

  it('at season end grants each Captain the trail in the tint of the highest rank reached; Salik none', async () => {
    const t = setup();
    const r = await t.service.runSeasonEnd(1, S1_END);
    expect(r).toEqual({
      seasonId: 1,
      status: 'done',
      eligible: 3,
      granted: 0,
      pendingCatalog: 3,
      alreadyDone: false,
    });
    expect(Object.fromEntries(t.granted)).toEqual({
      'u-saqr': 'TRL-101',
      'u-malik': 'TRL-104',
      'u-sx': 'TRL-105',
    });
  });

  it('M26d: a QA test account gets no season-end trail', async () => {
    const t = setup(undefined, ['u-malik']);
    const r = await t.service.runSeasonEnd(1, S1_END);
    expect(r).toMatchObject({ status: 'done', eligible: 2, pendingCatalog: 2 });
    expect([...t.granted.keys()]).toEqual(['u-saqr', 'u-sx']);
  });

  it('is idempotent per season: a finished run is not run again', async () => {
    const t = setup();
    await t.service.runSeasonEnd(1, S1_END);
    const again = await t.service.runSeasonEnd(1, S1_END);
    expect(again).toMatchObject({ status: 'done', alreadyDone: true });
    expect(t.rankRewards.grantSeasonTrail).toHaveBeenCalledTimes(3);
    // The daily cron skips finished seasons.
    expect(await t.service.runEndedSeasons(S1_END)).toEqual([]);
  });

  it('a season without trail IDs waits (logged, retried by the cron)', async () => {
    const t = setup({ seasons: [] });
    expect(await t.service.runSeasonEnd(1, S1_END)).toEqual({
      seasonId: 1,
      status: 'no_trail_ids',
    });
    expect(t.grants.startSeasonRun).not.toHaveBeenCalled();
  });

  it('runEndedSeasons stops at the first season still running', async () => {
    const t = setup();
    expect(
      await t.service.runEndedSeasons(new Date('2027-01-15T00:00:00Z')),
    ).toEqual([]);
    const [s1] = await t.service.runEndedSeasons(S1_END);
    expect(s1).toMatchObject({ seasonId: 1, status: 'done' });
  });

  it('guard: a season whose grant started is locked; other seasons stay editable', async () => {
    const t = setup();
    const next: SeasonTrailsConfig = {
      seasons: [
        { ...TRAILS_S1, trails: { ...TRAILS_S1.trails, saqr: 'TRL-111' } },
      ],
    };
    await expect(
      t.guard()(next, { seasons: [TRAILS_S1] }, S1_END),
    ).resolves.toBeUndefined();
    t.setRun({ seasonId: 1, status: 'running' });
    await expect(
      t.guard()(next, { seasons: [TRAILS_S1] }, S1_END),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: SEASON_TRAIL_LOCKED }),
    });
    // Removing it is a change too.
    await expect(
      t.guard()({ seasons: [] }, { seasons: [TRAILS_S1] }, S1_END),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: SEASON_TRAIL_LOCKED }),
    });
  });

  it('guard: a season trail may not also be a Daily Reward item (rank rewards only, R2)', async () => {
    const t = setup();
    const daily =
      DAILY_REWARD_WEEKS_DEFAULTS.launch_weeks[0].day3.item_id; // TRL-020
    await expect(
      t.guard()(
        {
          seasons: [
            {
              season_id: 2,
              trails: { ...TRAILS_S1.trails, saqr: daily },
            },
          ],
        },
        { seasons: [] },
        S1_END,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: SEASON_TRAIL_NOT_RANK_ONLY }),
    });
  });
});
