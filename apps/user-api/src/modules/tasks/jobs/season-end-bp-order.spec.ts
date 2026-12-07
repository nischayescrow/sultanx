import { Logger } from '@nestjs/common';
import { SeasonEndTaskService } from './season-end-task.service';
import { SeasonRankResetService } from '@/modules/player-rank-state/season-rank-reset.service';
import {
  carrySeasonState,
  subTierSizesOf,
} from '@/modules/player-rank-state/season-rank-reset';
import { DEFAULT_RANK_LADDER } from '@/modules/rank-config/defaults/default-rank-config';
import { RankSeasonService } from '@/modules/season/rank-season.service';
import { ClockService } from '@/modules/clock/clock.service';
import { BattlePassService } from '@/modules/battle-pass/battle-pass.service';
import { BATTLE_PASSES_DEFAULTS } from '@/modules/config/keys/battle-passes.schema';
import { SEASON_CALENDAR_DEFAULTS } from '@/modules/config/keys/season-calendar.schema';
import { MISSION_BOARDS_DEFAULTS } from '@/modules/config/keys/mission-boards.schema';
import { RANK_DEFAULTS } from '@/modules/config/keys/rank.schema';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

/**
 * BF21 · Maulik §95.27: the Battle Pass month jobs stay out of the
 * season-end chain. Running the chain (rank reset → trails → crew) and the
 * BP month roll (the grace-end auto-grant, `BattlePassGraceEndJob`) in
 * either order gives the same result.
 *
 * 8 Mar 2027 12:00 Riyadh: Season 1 ended on 1 Feb (the chain catches up the
 * reset) and BP1 (February) has just left its grace week. Real
 * `SeasonEndTaskService`, `SeasonRankResetService`, `RankSeasonService` and
 * `BattlePassService` over one in-memory world; trails and crew are
 * recorders that read the ended season's rank rows.
 */
const AT = new Date('2027-03-08T09:00:00Z');
const MALIK = 'u-malik';
const FURSAN = 'u-fursan';

type RankRow = {
  _id: string;
  userId: string;
  seasonId: number;
  rank: PlayerRankNo;
  peakRankThisSeason: PlayerRankNo;
  [k: string]: unknown;
};
type BpRow = {
  userId: string;
  passId: string;
  bpxp: number;
  tiersBought: number;
  premium: boolean;
  claimedFree: number[];
  claimedPremium: number[];
  graceSettledAt: Date | null;
};

function world() {
  const rankRows: RankRow[] = [
    {
      _id: 'r1',
      userId: MALIK,
      seasonId: 1,
      rank: PlayerRankNo.MALIK,
      peakRankThisSeason: PlayerRankNo.MALIK,
    },
    {
      _id: 'r2',
      userId: FURSAN,
      seasonId: 1,
      rank: PlayerRankNo.FURSAN,
      peakRankThisSeason: PlayerRankNo.FURSAN,
    },
  ];
  const resetRuns = new Map<number, Record<string, unknown>>();
  const displayRank = new Map<string, PlayerRankNo>();
  const bpRows: BpRow[] = [MALIK, FURSAN].map((userId, i) => ({
    userId,
    passId: 'BP1',
    bpxp: 170 * (6 + i * 6), // tier 6 / tier 12
    tiersBought: 0,
    premium: i === 1,
    claimedFree: [],
    claimedPremium: [],
    graceSettledAt: null,
  }));
  const grantKeys: string[] = [];
  const trailGrants: string[] = [];

  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockReturnValue(AT);
  const config = {
    get: jest.fn(async (key: string) =>
      key === 'battle_passes'
        ? BATTLE_PASSES_DEFAULTS
        : key === 'season_calendar'
          ? SEASON_CALENDAR_DEFAULTS
          : key === 'rank'
            ? RANK_DEFAULTS
            : MISSION_BOARDS_DEFAULTS,
    ),
  };
  const redis = {
    tryLock: jest.fn(async () => true),
    unlock: jest.fn(async () => undefined),
  };
  const rankSeasons = new RankSeasonService(
    config as never,
    clock,
    {} as never, // legacy `seasons` only feeds the start-up check
  );

  const find = (userId: string, seasonId: number) =>
    rankRows.find((r) => r.userId === userId && r.seasonId === seasonId) ??
    null;
  const rankStates = {
    ensureForUser: async (userId: string, seasonId: number) => {
      const have = find(userId, seasonId);
      if (have) return have;
      const prev = rankRows
        .filter((r) => r.userId === userId && r.seasonId < seasonId)
        .sort((a, b) => b.seasonId - a.seasonId)[0];
      const row: RankRow = {
        _id: `r${rankRows.length + 1}`,
        userId,
        seasonId,
        ...carrySeasonState(
          prev,
          seasonId,
          RANK_DEFAULTS.soft_reset,
          subTierSizesOf(DEFAULT_RANK_LADDER),
        ),
      };
      rankRows.push(row);
      return row;
    },
    syncUserDisplayRank: async (userId: string, rank: PlayerRankNo) => {
      displayRank.set(userId, rank);
    },
  };
  const stateRepo = {
    listSeasonUserIds: async (q: {
      seasonId: number;
      afterId?: string;
      limit: number;
    }) =>
      rankRows
        .filter((r) => r.seasonId === q.seasonId)
        .filter((r) => !q.afterId || r._id > q.afterId)
        .sort((a, b) => a._id.localeCompare(b._id))
        .slice(0, q.limit),
    findByUserAndSeason: async (userId: string, seasonId: number) =>
      find(userId, seasonId),
  };
  const runs = {
    findOne: (q: { fromSeasonId: number }) => ({
      lean: async () => resetRuns.get(q.fromSeasonId) ?? null,
    }),
    updateOne: async (
      q: { fromSeasonId: number },
      u: {
        $set: Record<string, unknown>;
        $setOnInsert?: Record<string, unknown>;
      },
    ) => {
      const cur = resetRuns.get(q.fromSeasonId);
      resetRuns.set(q.fromSeasonId, {
        ...(cur ? {} : (u.$setOnInsert ?? {})),
        ...cur,
        ...u.$set,
        startedAt: null,
        finishedAt: null,
      });
    },
  };
  const rankReset = new SeasonRankResetService(
    runs as never,
    rankStates as never,
    stateRepo as never,
    rankSeasons,
    {} as never,
    config as never,
    clock,
    redis as never,
    {} as never,
    {} as never,
  );
  const seasonTrails = {
    runEndedSeasons: async () => {
      for (const r of rankRows.filter((x) => x.seasonId === 1)) {
        const key = `trail:${r.userId}:1:${r.peakRankThisSeason}`;
        if (!trailGrants.includes(key)) trailGrants.push(key);
      }
      return [];
    },
  };
  const crewScores = { runEndedSeasons: async () => [] };
  const chain = new SeasonEndTaskService(
    rankReset,
    seasonTrails as never,
    crewScores as never,
    redis as never,
  );

  const bpRepo = {
    findGraceUnsettled: async (ids: readonly string[]) =>
      bpRows
        .filter((s) => ids.includes(s.passId) && !s.graceSettledAt)
        .map((s) => ({ ...s })),
    markClaimed: async (
      userId: string,
      passId: string,
      track: string,
      tier: number,
    ) => {
      const s = bpRows.find((r) => r.userId === userId && r.passId === passId)!;
      const list = track === 'premium' ? s.claimedPremium : s.claimedFree;
      if (list.includes(tier)) return false;
      list.push(tier);
      return true;
    },
    markGraceSettled: async (userId: string, passId: string, at: Date) => {
      const s = bpRows.find((r) => r.userId === userId && r.passId === passId)!;
      if (s.graceSettledAt) return false;
      s.graceSettledAt = at;
      return true;
    },
  };
  const battlePass = new BattlePassService(
    config as never,
    clock as never,
    bpRepo as never,
    { grant: async () => ({ granted: 0 }) } as never,
    {
      grant: async (g: { grantKey: string }) => {
        grantKeys.push(g.grantKey);
        return { created: true, item: { status: 'granted' } };
      },
    } as never,
    { emit: () => undefined } as never,
    { findActiveByUserId: async () => [] } as never,
    {} as never,
  );

  const snapshot = () => ({
    rankRows: rankRows
      .map(({ _id: _ignored, ...r }) => r)
      .sort((a, b) =>
        `${a.userId}:${a.seasonId}`.localeCompare(`${b.userId}:${b.seasonId}`),
      ),
    resetRuns: [...resetRuns.entries()],
    displayRank: [...displayRank.entries()].sort(),
    bpRows: bpRows.map((r) => ({
      ...r,
      claimedFree: [...r.claimedFree].sort((a, b) => a - b),
      claimedPremium: [...r.claimedPremium].sort((a, b) => a - b),
    })),
    grantKeys: [...grantKeys].sort(),
    trailGrants: [...trailGrants].sort(),
  });

  return {
    runChain: () => chain.runChain('cron'),
    runBpRoll: () => battlePass.autoGrantEnded(200, AT),
    snapshot,
  };
}

describe('BF21 §95.27: season-end chain and BP month roll, either order', () => {
  beforeEach(() => {
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('chain then BP roll = BP roll then chain', async () => {
    const a = world();
    await a.runChain();
    const bpGranted = await a.runBpRoll();

    const b = world();
    await b.runBpRoll();
    await b.runChain();

    const sa = a.snapshot();
    expect(sa).toEqual(b.snapshot());

    // Both jobs really did their work at this instant.
    expect(bpGranted).toBeGreaterThan(0);
    expect(sa.bpRows.every((r) => r.graceSettledAt)).toBe(true);
    expect(sa.resetRuns).toEqual([
      [1, expect.objectContaining({ status: 'done', created: 2 })],
    ]);
    const s2 = sa.rankRows.filter((r) => r.seasonId === 2);
    expect(s2.map((r) => [r.userId, r.rank, r.rankXp])).toEqual([
      [FURSAN, PlayerRankNo.SAQR, 250],
      [MALIK, PlayerRankNo.FURSAN, 565],
    ]);
    expect(sa.trailGrants).toHaveLength(2);
  });

  it('re-running both in the other order changes nothing (idempotent)', async () => {
    const w = world();
    await w.runChain();
    await w.runBpRoll();
    const once = w.snapshot();
    await w.runBpRoll();
    await w.runChain();
    expect(w.snapshot()).toEqual(once);
  });
});
