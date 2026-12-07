/**
 * M14 Progression views (read-only): Leaderboards (PRG-14/15/16/19/20/22) on
 * `GET /leaderboard/table?board=`, plus the read fields Missions (PRG-12) and
 * Achievements (PRG-13) show. GDD Leaderboards R2–R8, R15–R18.
 *
 * Seeds a season ladder position, ranked `matches` and stat rows for a guest
 * straight into Mongo (settle is G01), reads the boards, then removes every
 * row it wrote. Guests are removed by the harness.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m14-progression
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { SeasonService } from '../src/modules/season/season.service';
import { LadderBoardService } from '../src/modules/leaderboard/ladder-board.service';

type Row = {
  player_id: string;
  position: number | null;
  value: number | null;
  is_self: boolean;
  qualifying: boolean;
  rank_id: number;
};
type Board = {
  board: string;
  show_others_value: boolean;
  blank_art?: { photo: string; photo_frame: string };
  qualified: number;
  top: Row[];
  around: Row[];
  self: Row & {
    top_percent: number | null;
    matches: number;
    matches_needed: number;
  };
  has_friends: boolean | null;
  season: { season_id: number; name: string; ends_at: string } | null;
  search: { query: string; found: Row | null; rows: Row[] } | null;
};

const FURSAN = 4;
const BIG_SCORE = 987_654_321;

describe('M14 Progression views (e2e)', () => {
  let h: E2eHarness;
  let me: GuestSession;
  let seasonId: number;
  let duelModeId: Types.ObjectId;
  const matchIds: Types.ObjectId[] = [];
  const historyIds: Types.ObjectId[] = [];

  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const get = (s: GuestSession, path: string) =>
    request(h.server).get(path).set(h.authHeader(s.accessToken));
  const board = async (s: GuestSession, query: string): Promise<Board> => {
    const res = await get(s, `/leaderboard/table?${query}`);
    expect(res.status).toBe(200);
    return res.body.data as Board;
  };
  const fresh = () => h.app.get(LadderBoardService).clearSnapshots();

  beforeAll(async () => {
    h = await createE2eHarness();
    me = await h.auth('pc2_m14_me');
    const season = await h.app.get(SeasonService).requireActiveSeason();
    seasonId = season.seasonId;
    const mode = await h.connection
      .collection('gameModes')
      .findOne({ identity: 'DriftDual' }, { projection: { _id: 1 } });
    duelModeId = mode!._id as Types.ObjectId;
  }, 180000);

  afterAll(async () => {
    const user = oid(me);
    await h.connection
      .collection('matches')
      .deleteMany({ _id: { $in: matchIds } })
      .catch(() => undefined);
    await h.connection
      .collection('match-history')
      .deleteMany({ _id: { $in: historyIds } })
      .catch(() => undefined);
    for (const c of ['match-player-data', 'player-rank-state']) {
      await h.connection
        .collection(c)
        .deleteMany({ userId: user })
        .catch(() => undefined);
    }
    fresh();
    await closeHarness(h);
  }, 180000);

  it('rejects an unknown board, and the legacy table still needs gameMode', async () => {
    expect((await get(me, '/leaderboard/table?board=alltime')).status).toBe(
      400,
    );
    expect((await get(me, '/leaderboard/table')).status).toBe(400);
  });

  it('R3: a new Captain is not placed on Seasonal (0 / 5 matches)', async () => {
    fresh();
    const b = await board(me, 'board=seasonal');
    expect(b.board).toBe('seasonal');
    expect(b.season?.season_id).toBe(seasonId);
    expect(b.self.is_self).toBe(true);
    expect(b.self.position).toBeNull();
    expect(b.self.matches).toBe(0);
    expect(b.self.matches_needed).toBe(5);
    expect(b.self.top_percent).toBeNull();
    expect(b.top.length).toBeLessThanOrEqual(100);
    expect(b.top.some((r) => r.is_self)).toBe(false);
  });

  it('R5: no friends → Friends board hidden, Add friends prompt', async () => {
    const b = await board(me, 'board=friends');
    expect(b.has_friends).toBe(false);
    expect(b.top).toEqual([]);
    expect(b.self.qualifying).toBe(true);
  });

  it('R2/R3/R7 + A23: after 5 ranked matches the own row is placed with ladder RXP; others carry no RXP', async () => {
    const now = new Date();
    await h.connection.collection('player-rank-state').updateOne(
      { userId: oid(me), seasonId },
      {
        $set: {
          rank: FURSAN,
          subTier: 1,
          rankXp: 124,
          lastRankedMatchAt: now,
        },
        $setOnInsert: {
          demotionShieldActive: false,
          duelWinStreak: 0,
          placementRemaining: 0,
          lastDecayAt: null,
        },
      },
      { upsert: true },
    );
    const docs = Array.from({ length: 5 }, () => {
      const _id = new Types.ObjectId();
      matchIds.push(_id);
      return {
        _id,
        mode: 'duel',
        roomKind: 'matchmaking',
        status: 'ended',
        ranked: true,
        progression: true,
        capacity: 2,
        endedAt: now,
        participants: [
          { slot: 0, userId: oid(me), settlement: { paid: true } },
        ],
        createdAt: now,
        updatedAt: now,
      };
    });
    await h.connection.collection('matches').insertMany(docs);
    fresh();

    const b = await board(me, 'board=seasonal');
    expect(b.self.matches).toBe(5);
    expect(b.self.position).toBeGreaterThanOrEqual(1);
    // Fursan I entry 1,700 + 124 RXP in the sub-tier.
    expect(b.self.value).toBe(1824);
    expect(b.self.rank_id).toBe(FURSAN);
    expect(b.show_others_value).toBe(false);
    for (const r of [...b.top, ...b.around].filter((x) => !x.is_self)) {
      expect(r.value).toBeNull();
    }
    // Leaderboards #36: the blank placeholder's art keys ride on every board read.
    expect(b.blank_art?.photo).toEqual(expect.any(String));
    expect(b.blank_art?.photo_frame).toEqual(expect.any(String));
    if (b.qualified < 1000) expect(b.self.top_percent).toBeNull();

    const f = await board(me, 'board=friends');
    expect(f.self.qualifying).toBe(false);
    expect(f.self.matches).toBe(5);
  });

  it('R8: search jumps to a Captain by Player ID; unknown text → not found', async () => {
    const hit = await board(
      me,
      `board=seasonal&search=${encodeURIComponent(me.playerId)}`,
    );
    expect(hit.search?.found?.player_id).toBe(me.playerId);
    expect(hit.search?.rows.some((r) => r.player_id === me.playerId)).toBe(
      true,
    );

    const miss = await board(me, 'board=seasonal&search=zz_m14_nobody_77');
    expect(miss.search?.query).toBe('zz_m14_nobody_77');
    expect(miss.search?.found).toBeNull();
    expect(miss.search?.rows).toEqual([]);
  });

  it('R15–R18: Drift Duel High Score board, Seasonal and All-Time, value desc', async () => {
    const empty = await board(me, 'board=duel&stat=high_score&scope=season');
    expect(empty.self.position).toBeNull();

    const matchId = new Types.ObjectId();
    historyIds.push(matchId);
    const at = new Date();
    await h.connection.collection('match-history').insertOne({
      _id: matchId,
      roomId: `m14-e2e-${String(matchId)}`,
      gameMode: duelModeId,
      status: 2,
      startedAt: at,
      scoreboard: [],
      createdAt: at,
      updatedAt: at,
    });
    await h.connection.collection('match-player-data').insertOne({
      userId: oid(me),
      matchId,
      roomType: 0,
      isPrivateRoom: false,
      position: 1,
      finishTimeSec: 120,
      dnfReason: 0,
      xp: 0,
      coins: 0,
      rankXP: 0,
      driftScore: BIG_SCORE,
      topSpeed: 0,
      longestDriftTime: 12.34,
      highestSingleDriftScore: 0,
      reachedFinal3: false,
      settled: true,
      settledAt: at,
      multiAttempt: false,
      createdAt: at,
      updatedAt: at,
    });
    fresh();

    for (const scope of ['season', 'all']) {
      const b = await board(me, `board=duel&stat=high_score&scope=${scope}`);
      expect(b.board).toBe('duel');
      expect(b.self.value).toBe(BIG_SCORE);
      expect(b.self.position).toBeGreaterThanOrEqual(1);
      const values = b.top.map((r) => r.value ?? 0);
      expect([...values].sort((x, y) => y - x)).toEqual(values);
    }
    const drift = await board(me, 'board=duel&stat=longest_drift');
    expect(drift.self.value).toBe(12.3);
    const streak = await board(me, 'board=duel&stat=win_streak');
    expect(streak.self.value).toBe(1);
  });

  it('PRG-12: mission rows carry RC and difficulty; resets are Riyadh times', async () => {
    const res = await get(me, '/missions/board');
    expect(res.status).toBe(200);
    const body = res.body as {
      daily: Array<{ rc: number; difficulty: string; bpxp: number | null }>;
      weekly: Array<{ rc: number; difficulty: string }>;
      resets: { daily: string; weekly: string };
    };
    expect(new Date(body.resets.daily).getUTCHours()).toBe(21);
    expect(new Date(body.resets.weekly).getTime()).toBeGreaterThanOrEqual(
      new Date(body.resets.daily).getTime(),
    );
    for (const m of [...body.daily, ...body.weekly]) {
      expect(['easy', 'medium', 'hard']).toContain(m.difficulty);
      expect(m.rc).toBeGreaterThan(0);
    }
  });

  it('PRG-13: achievements carry ACH ids, tier titles and RC', async () => {
    const res = await get(me, '/achievement-progress/user');
    expect(res.status).toBe(200);
    const modes = res.body.data as Array<{
      tasks: Array<{
        achId: string | null;
        achievements: Array<{
          tierName: string;
          titleId: string | null;
          rc: number;
        }>;
      }>;
    }>;
    const tasks = modes.flatMap((m) => m.tasks);
    expect(tasks.length).toBeGreaterThan(0);
    for (const t of tasks.filter((x) => x.achId)) {
      expect(t.achId).toMatch(/^ACH-\d{3}$/);
      expect(t.achievements.map((a) => a.tierName)).toEqual([
        'bronze',
        'silver',
        'gold',
        'platinum',
        'royal',
      ]);
      for (const a of t.achievements) {
        expect(a.titleId).toMatch(/^TTL-\d{3}$/);
        expect(a.rc).toBe(100);
      }
    }
  });
});
