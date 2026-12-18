import { RANK_DEFAULTS } from '../config/keys/rank.schema';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { PlayerRankStateService } from './player-rank-state.service';
import { RankProgressionService } from './rank-progression.service';
import type { RankCorrection, RankReversal } from './rank-reversal';

const { SALIK, SAQR, FURSAN, AMEER, MALIK, SULTAN_X } = PlayerRankNo;
const LADDER = [
  { rank: SALIK, subTierCount: 0, xpPerSubTier: 200 },
  { rank: SAQR, subTierCount: 3, xpPerSubTier: 500 },
  { rank: FURSAN, subTierCount: 3, xpPerSubTier: 750 },
  { rank: AMEER, subTierCount: 3, xpPerSubTier: 1000 },
  { rank: MALIK, subTierCount: 3, xpPerSubTier: 2000 },
  { rank: SULTAN_X, subTierCount: 0, xpPerSubTier: 0 },
];
const U = 'user-1';
const NOW = new Date('2026-12-16T12:00:00Z');

type Row = Record<string, any>;

/** The real service on an in-memory rank row per season. */
function setup(rows: Row[], currentSeason = 2) {
  const find = (seasonId: number) => rows.find((r) => r.seasonId === seasonId);
  const user = { rank: find(currentSeason)?.rank as PlayerRankNo };
  const cache = new Map<string, Row>();
  const repo = {
    findByUserAndSeason: jest.fn(async (_u: string, s: number) => {
      const r = find(s);
      return r ? structuredClone(r) : null;
    }),
    updateByUserAndSeason: jest.fn(async (_u: string, s: number, patch: Row) =>
      structuredClone(Object.assign(find(s)!, patch)),
    ),
    applyReversal: jest.fn(async (_u: string, s: number, r: RankReversal) => {
      const row = find(s);
      if (
        !row ||
        row.rank !== r.from.rank ||
        row.subTier !== r.from.subTier ||
        row.rankXp !== r.from.rankXp ||
        (row.rankReversals ?? []).some(
          (x: RankReversal) => x.matchId === r.matchId,
        )
      )
        return null;
      Object.assign(row, r.to);
      if (r.to.rank !== r.from.rank) row.peakRankThisSeason = r.to.rank;
      row.rankReversals = [...(row.rankReversals ?? []), r];
      return structuredClone(row);
    }),
    applyCorrection: jest.fn(
      async (_u: string, s: number, c: RankCorrection) => {
        const row = find(s);
        if (
          !row ||
          row.rankXp !== c.from.rankXp ||
          (row.rankCorrections ?? []).some(
            (x: RankCorrection) => x.matchId === c.matchId,
          )
        )
          return null;
        Object.assign(row, c.to);
        row.rankCorrections = [...(row.rankCorrections ?? []), c];
        return structuredClone(row);
      },
    ),
  };
  const svc = Object.create(PlayerRankStateService.prototype) as Row &
    PlayerRankStateService;
  Object.assign(svc, {
    stateRepo: repo,
    rankConfigService: { getActive: async () => ({ ladder: LADDER }) },
    rankSeasons: { seasonIdAt: async () => currentSeason },
    config: { get: async () => RANK_DEFAULTS },
    redisService: {
      del: jest.fn(async (k: string) => void cache.delete(k)),
      set: jest.fn(async (k: string, v: Row) => void cache.set(k, v)),
    },
    userService: {
      findLeanById: async () => ({ ...user }),
      updateById: jest.fn(async (_u: string, p: Row) => {
        Object.assign(user, p);
      }),
    },
    logger: { error: jest.fn(), warn: jest.fn() },
  });
  return { svc, repo, rows, user, cache };
}

const row = (
  seasonId: number,
  rank: PlayerRankNo,
  subTier: number,
  rankXp: number,
  extra: Row = {},
): Row => ({
  seasonId,
  rank,
  subTier,
  rankXp,
  peakRankThisSeason: rank,
  lastRankedMatchAt: NOW,
  ...extra,
});
const PROMOTION = {
  matchId: 'm1',
  before: { rank: FURSAN, subTier: 3, rankXp: 730 },
  after: { rank: AMEER, subTier: 1, rankXp: 0 },
  paidAt: new Date('2026-12-16T09:00:00Z'),
  at: NOW,
};

describe('rank state: a voided match comes off the ladder (BF69)', () => {
  it('rank, highest rank of the season, User.rank and the Redis copy follow', async () => {
    const t = setup([row(2, AMEER, 1, 5)]);
    const done = await t.svc.reverseMatch(U, 2, PROMOTION);
    expect(done).toMatchObject({ paid: 20, taken: 20 });
    expect(t.rows[0]).toMatchObject({
      rank: FURSAN,
      subTier: 3,
      rankXp: 735,
      peakRankThisSeason: FURSAN,
    });
    expect(t.user.rank).toBe(FURSAN);
    expect([...t.cache.values()]).toEqual([
      expect.objectContaining({ rank: FURSAN, rankXp: 735 }),
    ]);
  });

  it('a repeat takes nothing more and only refreshes what follows', async () => {
    const t = setup([row(2, AMEER, 1, 5)]);
    const first = await t.svc.reverseMatch(U, 2, PROMOTION);
    t.user.rank = AMEER; // the first call died before User.rank
    t.cache.clear();
    const again = await t.svc.reverseMatch(U, 2, PROMOTION);
    expect(again).toEqual(first);
    expect(t.rows[0].rankXp).toBe(735);
    expect(t.repo.applyReversal).toHaveBeenCalledTimes(1);
    expect(t.user.rank).toBe(FURSAN);
    expect(t.cache.size).toBe(1);
  });

  it('a match that settles in between is not lost: the take-back starts again from the new place', async () => {
    const t = setup([row(2, AMEER, 1, 5)]);
    t.repo.applyReversal.mockImplementationOnce(async () => {
      t.rows[0].rankXp = 45;
      return null;
    });
    await t.svc.reverseMatch(U, 2, PROMOTION);
    expect(t.rows[0]).toMatchObject({ rank: AMEER, subTier: 1, rankXp: 25 });
  });

  it('an ended season: only its row changes when the Captain already raced in the new one', async () => {
    const t = setup([row(1, AMEER, 1, 5), row(2, FURSAN, 1, 60)]);
    await t.svc.reverseMatch(U, 1, PROMOTION);
    expect(t.rows[0]).toMatchObject({
      rank: FURSAN,
      peakRankThisSeason: FURSAN,
    });
    expect(t.rows[1]).toMatchObject({ rank: FURSAN, rankXp: 60 });
    expect(t.user.rank).toBe(FURSAN);
  });

  it('an ended season: the next start is worked out again while the Captain has no ranked match in it', async () => {
    // Ameer → Saqr III 375; Fursan → Saqr II 250 (Rank Algorithm #21, #22)
    const t = setup(
      [
        row(1, AMEER, 1, 5),
        row(2, SAQR, 3, 375, { lastRankedMatchAt: null }),
        row(3, SAQR, 1, 125, { lastRankedMatchAt: null }),
      ],
      3,
    );
    await t.svc.reverseMatch(U, 1, PROMOTION);
    expect(t.rows[1]).toMatchObject({
      rank: SAQR,
      subTier: 2,
      rankXp: 250,
      seasonEndReveal: { fromSeasonId: 1, endRank: FURSAN },
    });
    // and the season after that one starts from the new row
    expect(t.repo.updateByUserAndSeason).toHaveBeenCalledWith(
      U,
      3,
      expect.objectContaining({
        rank: SAQR,
        seasonEndReveal: expect.objectContaining({ fromSeasonId: 2 }),
      }),
    );
  });

  it('no rank row for the season (account deleted) → null', async () => {
    const t = setup([row(2, AMEER, 1, 5)]);
    await expect(t.svc.reverseMatch(U, 1, PROMOTION)).resolves.toBeNull();
  });
});

describe('rank rewards around a reversal (BF69)', () => {
  function progression(done: RankReversal | null) {
    const svc = Object.create(RankProgressionService.prototype) as Row &
      RankProgressionService;
    const onFullRankPromotion = jest.fn(async () => ({}));
    Object.assign(svc, {
      playerRankStateService: { reverseMatch: jest.fn(async () => done) },
      rankRewards: { onFullRankPromotion },
    });
    return { svc, onFullRankPromotion };
  }
  const reversal = (from: PlayerRankNo, to: PlayerRankNo) =>
    ({
      from: { rank: from, subTier: 1, rankXp: 0 },
      to: { rank: to, subTier: 1, rankXp: 0 },
    }) as RankReversal;

  it('a rank drop pays and takes no reward', async () => {
    const t = progression(reversal(AMEER, FURSAN));
    await t.svc.reverseMatch(U, 2, PROMOTION);
    expect(t.onFullRankPromotion).not.toHaveBeenCalled();
  });

  it('a given-back loss that lifts a rank pays that promotion (its key pays once)', async () => {
    const t = progression(reversal(FURSAN, AMEER));
    await t.svc.reverseMatch(U, 2, PROMOTION);
    expect(t.onFullRankPromotion).toHaveBeenCalledWith(U, 2, AMEER, {
      matchId: 'm1',
    });
  });
});

describe('rank state: RXP a late correction adds (BF73)', () => {
  const FIX = { matchId: 'm1', add: 68, at: NOW };

  it('once per match; a repeat returns the first one and refreshes the copies', async () => {
    const t = setup([row(2, FURSAN, 3, 719)]);
    const first = await t.svc.correctMatch(U, 2, FIX);
    expect(first).toMatchObject({ added: 31, to: { rank: AMEER, rankXp: 0 } });
    expect(t.user.rank).toBe(AMEER);
    t.user.rank = FURSAN; // the first call died before User.rank
    t.cache.clear();
    expect(await t.svc.correctMatch(U, 2, FIX)).toEqual(first);
    expect(t.rows[0]).toMatchObject({ rank: AMEER, subTier: 1, rankXp: 0 });
    expect(t.repo.applyCorrection).toHaveBeenCalledTimes(1);
    expect(t.user.rank).toBe(AMEER);
    expect(t.cache.size).toBe(1);
  });

  it('a match that settles in between is not lost', async () => {
    const t = setup([row(2, FURSAN, 1, 79)]);
    t.repo.applyCorrection.mockImplementationOnce(async () => {
      t.rows[0].rankXp = 120;
      return null;
    });
    await t.svc.correctMatch(U, 2, FIX);
    expect(t.rows[0].rankXp).toBe(188);
  });

  it('the void of the same match takes the correction back as well', async () => {
    const t = setup([row(2, FURSAN, 1, 79)]);
    await t.svc.correctMatch(U, 2, FIX);
    const done = await t.svc.reverseMatch(U, 2, {
      matchId: 'm1',
      before: { rank: FURSAN, subTier: 1, rankXp: 100 },
      after: { rank: FURSAN, subTier: 1, rankXp: 79 },
      paidAt: NOW,
      at: NOW,
    });
    expect(done).toMatchObject({ taken: 47 });
    expect(t.rows[0].rankXp).toBe(100);
  });

  it('no row for that season: nothing to correct', async () => {
    expect(await setup([]).svc.correctMatch(U, 2, FIX)).toBeNull();
  });
});

describe('rank progression: a correction that promotes (BF73)', () => {
  const setupProgression = (to: PlayerRankNo) => {
    const rewards = { onFullRankPromotion: jest.fn(async () => undefined) };
    const svc = Object.create(
      RankProgressionService.prototype,
    ) as RankProgressionService;
    Object.assign(svc, {
      playerRankStateService: {
        correctMatch: async () => ({
          matchId: 'm1',
          added: 31,
          from: { rank: FURSAN, subTier: 3, rankXp: 719 },
          to: { rank: to, subTier: 1, rankXp: 0 },
          at: NOW,
        }),
      },
      rankRewards: rewards,
    });
    return { svc, rewards };
  };
  const FIX = { matchId: 'm1', add: 68, at: NOW };

  it('pays the promotion of the new rank for that season', async () => {
    const t = setupProgression(AMEER);
    await t.svc.correctMatch(U, 2, FIX);
    expect(t.rewards.onFullRankPromotion).toHaveBeenCalledWith(U, 2, AMEER, {
      matchId: 'm1',
    });
  });

  it('pays nothing while the full rank stays', async () => {
    const t = setupProgression(FURSAN);
    await t.svc.correctMatch(U, 2, FIX);
    expect(t.rewards.onFullRankPromotion).not.toHaveBeenCalled();
  });
});
