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

describe('rank state: the floor of a later void (BF84, Rank Algorithm #11)', () => {
  const T = (hhmm: string) => new Date(`2026-12-16T${hhmm}:00Z`);
  const place = (rank: PlayerRankNo, subTier: number, rankXp: number) => ({
    rank,
    subTier,
    rankXp,
  });

  it('a rank-up from a correction of an earlier match counts: the void of the next match keeps it', async () => {
    // X 08:00 lost (472), Y 09:00 won +25 (497), X corrected 11:00: Fursan.
    const t = setup([row(2, SAQR, 3, 497)]);
    const fix = await t.svc.correctMatch(U, 2, {
      matchId: 'x',
      add: 38,
      paidAt: T('08:00'),
      at: T('11:00'),
    });
    expect(fix).toMatchObject({ added: 3, owed: 38, paidAt: T('08:00') });
    expect(t.rows[0]).toMatchObject({ rank: FURSAN, subTier: 1, rankXp: 0 });

    const done = await t.svc.reverseMatch(U, 2, {
      matchId: 'y',
      before: place(SAQR, 3, 472),
      after: place(SAQR, 3, 497),
      paidAt: T('09:00'),
      at: NOW,
    });
    // Had X been a win from the start, Y started in Fursan I.
    expect(done).toMatchObject({ paid: 25, taken: 0, floorRank: FURSAN });
    expect(t.rows[0]).toMatchObject({ rank: FURSAN, subTier: 1, rankXp: 0 });
    expect(t.repo.applyReversal).toHaveBeenLastCalledWith(
      U,
      2,
      expect.objectContaining({ to: place(FURSAN, 1, 0) }),
    );
    expect(t.user.rank).toBe(FURSAN);
  });

  it('a correction of a later match is no floor: the voided match paid before it', async () => {
    // Y 08:00 won +25 (497), X 09:00 lost (489), X corrected 11:00 (+38: Fursan).
    const t = setup([row(2, SAQR, 3, 489)]);
    await t.svc.correctMatch(U, 2, {
      matchId: 'x',
      add: 38,
      paidAt: T('09:00'),
      at: T('11:00'),
    });
    const done = await t.svc.reverseMatch(U, 2, {
      matchId: 'y',
      before: place(SAQR, 3, 472),
      after: place(SAQR, 3, 497),
      paidAt: T('08:00'),
      at: NOW,
    });
    expect(done).toMatchObject({ floorRank: SAQR, taken: 25 });
    expect(t.rows[0]).toMatchObject({ rank: SAQR, subTier: 3, rankXp: 475 });
  });

  it('a corrected match voided later: its correction is no floor any more', async () => {
    // X 08:00 lost (480 → 472), Y 09:00 won (497), X corrected 10:00 (Fursan
    // I 0, 3 added), X voided 11:00 (−8 and +3 undone: Fursan I 5).
    const t = setup([row(2, SAQR, 3, 497)]);
    await t.svc.correctMatch(U, 2, {
      matchId: 'x',
      add: 38,
      paidAt: T('08:00'),
      at: T('10:00'),
    });
    const voidX = await t.svc.reverseMatch(U, 2, {
      matchId: 'x',
      before: place(SAQR, 3, 480),
      after: place(SAQR, 3, 472),
      paidAt: T('08:00'),
      at: T('11:00'),
    });
    expect(voidX).toMatchObject({ paid: -5, to: place(FURSAN, 1, 5) });

    const voidY = await t.svc.reverseMatch(U, 2, {
      matchId: 'y',
      before: place(SAQR, 3, 472),
      after: place(SAQR, 3, 497),
      paidAt: T('09:00'),
      at: NOW,
    });
    // As if neither match was played: back at 480.
    expect(voidY).toMatchObject({ floorRank: SAQR, taken: 25 });
    expect(t.rows[0]).toMatchObject({ rank: SAQR, subTier: 3, rankXp: 480 });
  });

  it('a correction from before BF84 (no paid time) changes nothing', async () => {
    const t = setup([
      row(2, FURSAN, 1, 0, {
        rankCorrections: [
          {
            matchId: 'x',
            added: 3,
            from: place(SAQR, 3, 497),
            to: place(FURSAN, 1, 0),
            at: T('11:00'),
          },
        ],
      }),
    ]);
    const done = await t.svc.reverseMatch(U, 2, {
      matchId: 'y',
      before: place(SAQR, 3, 472),
      after: place(SAQR, 3, 497),
      paidAt: T('09:00'),
      at: NOW,
    });
    expect(done).toMatchObject({ floorRank: SAQR, taken: 25 });
  });

  it('a void of an earlier match made before this one paid is in its start already: not counted twice', async () => {
    // X 08:00 +30 (Fursan I 40), X voided 08:30 (Fursan I 10); later Ameer I
    // 10; Y 09:00 +20 (Ameer I 30); a loss −35 (Ameer I 0, rank floor).
    const t = setup([
      row(2, AMEER, 1, 0, {
        rankReversals: [
          {
            matchId: 'x',
            paid: 30,
            taken: 30,
            floorRank: FURSAN,
            from: place(FURSAN, 1, 40),
            to: place(FURSAN, 1, 10),
            paidAt: T('08:00'),
            at: T('08:30'),
          },
        ],
      }),
    ]);
    const done = await t.svc.reverseMatch(U, 2, {
      matchId: 'y',
      before: place(AMEER, 1, 10),
      after: place(AMEER, 1, 30),
      paidAt: T('09:00'),
      at: NOW,
    });
    // Ameer was held before Y: no demotion (before BF84: Fursan III 730).
    expect(done).toMatchObject({ floorRank: AMEER, taken: 0 });
    expect(t.rows[0]).toMatchObject({ rank: AMEER, subTier: 1, rankXp: 0 });
  });

  it('a void of an earlier match made after this one paid still counts (BF69)', async () => {
    // X 08:00 Fursan III 730 → Ameer I 0 (+20), Y 09:00 +30, X voided 10:00.
    const t = setup([
      row(2, AMEER, 1, 10, {
        rankReversals: [
          {
            matchId: 'x',
            paid: 20,
            taken: 20,
            floorRank: FURSAN,
            from: place(AMEER, 1, 30),
            to: place(AMEER, 1, 10),
            paidAt: T('08:00'),
            at: T('10:00'),
          },
        ],
      }),
    ]);
    const done = await t.svc.reverseMatch(U, 2, {
      matchId: 'y',
      before: place(AMEER, 1, 0),
      after: place(AMEER, 1, 30),
      paidAt: T('09:00'),
      at: NOW,
    });
    expect(done).toMatchObject({ floorRank: FURSAN, taken: 30 });
    expect(t.rows[0]).toMatchObject({ rank: FURSAN, subTier: 3, rankXp: 730 });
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
