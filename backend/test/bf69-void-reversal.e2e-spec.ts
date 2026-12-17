/**
 * BF69 (Anti-Cheat #12) against the development Mongo + Redis (full app,
 * guest accounts, real HTTP): a Drift Duel is played, settled and paid, then
 * staff void it; the server takes it back as if it never happened.
 * - Void: RC, LXP, RXP, EXP; level and rank drop; boards, Statistics and the
 *   Redis copies follow; level-up and rank-up rewards stay.
 * - Reclaim again takes nothing twice; the rank and level reached again in the
 *   same season pay no second 200 RC, item or level reward.
 * - A part that fails is named and finished by Reclaim.
 * - RC already spent: never below 0, the rest later.
 * - Suspend on a match that cost RXP gives it back.
 * - A held match (never paid) changes nothing.
 * Guests, matches, ledger rows, flags, audit rows and the Crew made here are
 * removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf69-void-reversal --testPathIgnorePatterns=prod-live-api
 */
// The harness (AppModule) loads first so module files load in app order.
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import request from 'supertest';
import { Types } from 'mongoose';
import { Queue } from 'bullmq';
import type Redis from 'ioredis';
import { BULLMQ_REDIS } from '../src/modules/redis/redis.constant';
import { MatchService } from '../src/modules/match/match.service';
import { MatchRosterService } from '../src/modules/match/match-roster.service';
import { MatchDeadlineScheduler } from '../src/modules/match/match-deadline.scheduler';
import { ThrottlerBehindProxyGuard } from '../src/common/guards/throttler-behind-proxy.guard';
import { batches, drive } from './utils/telemetry-fixture.builder';
import { ClockService } from '../src/modules/clock/clock.service';
import { MatchPlayerDataService } from '../src/modules/match-player-data/match-player-data.service';
import { MatchSettleService } from '../src/modules/match-settle/match-settle.service';
import { ScoringService } from '../src/modules/scoring/scoring.service';
import type { Samples } from '../src/modules/scoring/scoring.types';
import { LadderSourceRepository } from '../src/modules/leaderboard/repositories/ladder-source.repository';
import {
  PlayerRankNo,
  UserRole,
} from '../src/modules/user/schemas/user.schema';

const SEC = 1000;
/** Virtual start: in the running season, and every match ends before now. */
const T0 = new Date(Date.now() - 3 * 3_600 * SEC);
const { FURSAN, AMEER, SAQR } = PlayerRankNo;

/** 120 s: 5° cruise, one long drift at 85°, 5° to the end. */
const run = (driftS: number, kmh: number) => [
  { ticks: 40, kmh, deg: 5 },
  { ticks: driftS * 20, kmh, deg: 85 },
  { ticks: 2_360 - driftS * 20, kmh, deg: 5 },
];
const WIN = run(80, 158);
const LOSE = run(30, 94);

describe('BF69 void of a paid match (e2e)', () => {
  let h: E2eHarness;
  let settle: MatchSettleService;
  let A: GuestSession;
  let B: GuestSession;
  let staff: GuestSession;
  let crewId: string;
  const scoring = new ScoringService();
  const clock = { value: T0 };
  const matchIds: string[] = [];
  const flagIds: string[] = [];
  const sessions = new Map<string, string>();
  let seq = 0;

  /** The client's total must agree with its telemetry, or the result is held. */
  const pointsOf = (samples: Samples) =>
    scoring.scoreBatches([
      { tick_start: 0, tick_count: samples.px.length, samples },
    ]).stats.drift_points;
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const col = (name: string) => h.connection.collection(name);
  const auth = (s: GuestSession) => h.authHeader(s.accessToken);
  const at = (ms: number) => {
    clock.value = new Date(T0.getTime() + ms);
  };

  async function ticket(s: GuestSession, fusion: string) {
    const res = await request(h.server)
      .post('/matches/tickets')
      .set(auth(s))
      .send({
        request_id: `7f1c2c5e-3c1a-4b7e-9a4f-${(Date.now() * 100 + ++seq).toString(16).slice(-12).padStart(12, '0')}`,
        play_session_id: sessions.get(s.mongoId),
        client_build: 120,
        mode: 'drift_duel',
        room_kind: 'auto',
        fusion_session: fusion,
      });
    if (res.status !== 200)
      throw new Error(`ticket ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.data;
  }

  /** A and B race one Drift Duel; returns its id once it is settled. */
  async function duel(
    offsetMs: number,
    drives: { a: typeof WIN; b: typeof WIN },
    opts: { aBadHud?: boolean } = {},
  ): Promise<string> {
    at(offsetMs);
    const fusion = `fs-bf69-${Date.now().toString(36)}-${++seq}`;
    const anchor = await h.app.get(MatchRosterService).human(A.mongoId, 0);
    await h.app.get(MatchService).createQueued({
      mode: 'drift_duel',
      fusionSession: fusion,
      reserved: [A.mongoId, B.mongoId],
      aiFill: 0,
      botRank: anchor.rank,
    });
    const seats = [
      { s: A, t: await ticket(A, fusion), d: drive(drives.a, { x: 0 }) },
      {
        s: B,
        t: await ticket(B, fusion),
        d: drive(drives.b, { x: 5_000_000 }),
      },
    ];
    const id = seats[0].t.claims.match_id as string;
    matchIds.push(id);
    const post = (seat: (typeof seats)[0], path: string, body: object) =>
      request(h.server)
        .post(`/matches/${id}/${path}`)
        .set(auth(seat.s))
        .set('x-match-ticket', seat.t.ticket)
        .set('content-type', 'application/json')
        .send(JSON.stringify(body));
    expect((await post(seats[0], 'start', { ai_fill: 0 })).status).toBeLessThan(
      300,
    );
    at(offsetMs + 121 * SEC);
    for (const seat of seats) {
      const bad = opts.aBadHud && seat.s === A;
      for (const batch of batches(seat.t as never, seat.d, {
        extra: bad
          ? (i) => ({ hud: { points_total: 1_000_000 * (i + 1) } })
          : undefined,
      }))
        expect((await post(seat, 'telemetry', batch)).status).toBe(200);
    }
    for (const seat of seats) {
      const res = await post(seat, 'finish', {
        exit: 'finished',
        last_seq: -1,
        client_summary: {
          drift_points: pointsOf(seat.d),
          longest_drift_ms: 0,
          peak_drift_speed_dkmh: 0,
          best_single_drift: 0,
        },
      });
      expect(res.status).toBe(202);
    }
    await settle.settleMatch(id);
    for (let i = 0; i < 120; i++) {
      const m = await col('matches').findOne(
        { _id: new Types.ObjectId(id) },
        { projection: { status: 1 } },
      );
      if (m?.status === 'settled') return id;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`match ${id} did not settle`);
  }

  const result = async (s: GuestSession, id: string) => {
    const res = await request(h.server)
      .get(`/matches/${id}/result`)
      .set(auth(s));
    expect(res.status).toBe(200);
    return res.body.data;
  };

  /** An open flag on a settled match, as the validation writes one. */
  async function flag(s: GuestSession, id: string): Promise<string> {
    const match = (await col('matches').findOne({
      _id: new Types.ObjectId(id),
    }))!;
    const slot = match.participants.find(
      (p: any) => String(p.userId) === s.mongoId,
    ).slot as number;
    const existing = await col('anti_cheat_flags').findOne({
      matchId: match._id,
      slot,
    });
    if (existing) return String(existing._id);
    const { insertedId } = await col('anti_cheat_flags').insertOne({
      matchId: match._id,
      userId: oid(s),
      slot,
      mode: 'drift_duel',
      level: 'review',
      reasons: ['outlier'],
      findings: [],
      physicsV: 1,
      status: 'open',
      autoClosedReason: null,
      outcome: null,
      decidedBy: null,
      decidedAt: null,
      decisionReason: null,
      suspensionId: null,
      reclaim: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return String(insertedId);
  }

  const decide = (
    flagId: string,
    action: 'void' | 'reclaim' | 'suspend',
    body: object = {},
  ) => {
    if (!flagIds.includes(flagId)) flagIds.push(flagId);
    return request(h.server)
      .post(`/anti-cheat/admin/flags/${flagId}/${action}`)
      .set(auth(staff))
      .send({ reason: `bf69 ${action}`, ...body });
  };

  const rankRow = async (s: GuestSession) => {
    const [row] = await col('player-rank-state')
      .find({ userId: oid(s) })
      .sort({ seasonId: -1 })
      .limit(1)
      .toArray();
    return row;
  };
  /** Puts a Captain on a place of the ladder (row, profile, Redis copy). */
  async function place(
    s: GuestSession,
    rank: PlayerRankNo,
    subTier: number,
    rankXp: number,
  ) {
    const res = await request(h.server)
      .get('/player-rank-state/user')
      .set(auth(s));
    expect(res.status).toBe(200);
    const row = await rankRow(s);
    await col('player-rank-state').updateOne(
      { _id: row._id },
      { $set: { rank, subTier, rankXp, peakRankThisSeason: rank } },
    );
    await col('users').updateOne({ _id: oid(s) }, { $set: { rank } });
    await h.redis.delPattern(`playerRankState:${s.mongoId}:*`);
    await h.redis.delPattern(`userData:${s.mongoId}:*`);
  }
  async function setUser(s: GuestSession, fields: Record<string, unknown>) {
    await col('users').updateOne({ _id: oid(s) }, { $set: fields });
    await h.redis.delPattern(`userData:${s.mongoId}:*`);
  }

  const snapshot = async (s: GuestSession) => {
    const [user, rank, crew, board, stats, api] = await Promise.all([
      col('users').findOne({ _id: oid(s) }),
      rankRow(s),
      col('crews').findOne({ _id: new Types.ObjectId(crewId) }),
      col('leaderboard')
        .find({ userId: oid(s) })
        .toArray(),
      request(h.server)
        .get(`/profile/${s.playerId}/stats?mode=duel&season=all`)
        .set(auth(s)),
      request(h.server).get('/player-rank-state/user').set(auth(s)),
    ]);
    const sum = (f: string) => board.reduce((n, r) => n + (r[f] ?? 0), 0);
    return {
      rc: user!.totalRc as number,
      lxp: (user!.totalXp ?? 0) as number,
      level: (user!.level ?? 1) as number,
      profileRank: user!.rank as number,
      rank: {
        rank: rank.rank,
        subTier: rank.subTier,
        rankXp: rank.rankXp,
        peak: rank.peakRankThisSeason,
      },
      rankApi: api.body.data,
      crewExp: (crew?.crewExp ?? 0) as number,
      boards: {
        daily: sum('dailyRankXp'),
        weekly: sum('weeklyRankXp'),
        season: sum('seasonRankXp'),
      },
      stats: stats.body.data,
    };
  };
  const rewards = async (s: GuestSession) => {
    const [grants, levelRows, debits] = await Promise.all([
      col('reward_grants')
        .find({ userId: oid(s) })
        .toArray(),
      col('level-progress')
        .find({ userId: { $in: [oid(s), s.mongoId] } as never })
        .toArray(),
      col('wallet_transactions')
        .find({ userId: oid(s), source: 'reclaim' })
        .toArray(),
    ]);
    return {
      keys: grants.map((g) => g.grantKey as string).sort(),
      promoRc: grants
        .filter((g) => String(g.grantKey).startsWith('rank_promo:'))
        .map((g) => g.rc?.granted),
      levels: levelRows.map((r) => r.currentLevel as number).sort(),
      debits: debits.map((d) => [d.currency, d.amount]).sort(),
    };
  };

  beforeAll(async () => {
    jest
      .spyOn(ThrottlerBehindProxyGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    h = await createE2eHarness();
    jest
      .spyOn(h.app.get(ClockService), 'now')
      .mockImplementation(() => clock.value);
    jest.spyOn(h.redis, 'checkRateLimit').mockResolvedValue(true);
    // Another server's deadline worker on the shared Redis would end these
    // virtual-time matches on the real clock.
    jest
      .spyOn(h.app.get(MatchDeadlineScheduler), 'schedule')
      .mockResolvedValue(undefined);
    settle = h.app.get(MatchSettleService);
    A = await h.auth('bf69-a');
    B = await h.auth('bf69-b');
    staff = await h.auth('bf69-staff');
    await setUser(staff, { role: UserRole.ADMIN });
    at(0);
    for (const s of [A, B]) {
      const res = await request(h.server)
        .post('/play-sessions')
        .set(auth(s))
        .send({ reason: 'cold_start' });
      expect(res.status).toBeLessThan(300);
      sessions.set(s.mongoId, res.body.data.play_session_id);
    }
    const tag = String(Date.now()).slice(-3);
    const crew = await request(h.server)
      .post('/crew')
      .set(auth(A))
      .send({ name: `BF69 Crew ${tag}`, tag: `V${tag}`, visibility: 0 });
    expect(crew.status).toBe(201);
    crewId = String(crew.body.data.id);
    // The Crew is made at the real time, the matches run on the virtual clock.
    await col('crew-members').updateMany(
      { crewId: new Types.ObjectId(crewId) },
      { $set: { createdAt: new Date(T0.getTime() - 86_400 * SEC) } },
    );
    // One match from Ameer and from Captain Level 2.
    await place(A, FURSAN, 3, 730);
    await place(B, SAQR, 2, 50);
    await setUser(A, { totalXp: 60, level: 1, levelTarget: 100 });
  }, 180_000);

  afterAll(async () => {
    jest.restoreAllMocks();
    if (!h) return;
    const deadlines = new Queue('match-deadline', {
      connection: h.app.get<Redis>(BULLMQ_REDIS),
    });
    for (const m of matchIds)
      for (const kind of ['start', 'end'])
        await deadlines.remove(`${m}-${kind}`).catch(() => undefined);
    await deadlines.close();
    const ids = matchIds.map((m) => new Types.ObjectId(m));
    const users = h.cleanup.getUserIds().map((u) => new Types.ObjectId(u));
    const byUser = { userId: { $in: users } };
    await Promise.all([
      col('matches').deleteMany({ _id: { $in: ids } }),
      col('match_telemetry').deleteMany({ matchId: { $in: ids } }),
      col('anti_cheat_flags').deleteMany({ matchId: { $in: ids } }),
      col('match-history').deleteMany({ _id: { $in: ids } }),
      col('wallet_transactions').deleteMany(byUser),
      col('mission-progress').deleteMany(byUser),
      col('training_bests').deleteMany(byUser),
      col('suspensions').deleteMany(byUser),
      col('admin_audit_log').deleteMany({
        $or: [
          { actorId: { $in: users } },
          { target: { $in: flagIds.map((f) => `anti_cheat_flag:${f}`) } },
          {
            target: {
              $in: [A, B].filter(Boolean).map((s) => `player:${s.playerId}`),
            },
          },
        ],
      }),
      col('recent-players').deleteMany({
        $or: [{ userId: { $in: users } }, { recentPlayerId: { $in: users } }],
      }),
      ...(crewId
        ? [
            col('crews').deleteMany({ _id: new Types.ObjectId(crewId) }),
            col('crew-members').deleteMany({
              crewId: new Types.ObjectId(crewId),
            }),
            col('crew-season-scores').deleteMany({
              crewId: new Types.ObjectId(crewId),
            }),
          ]
        : []),
    ]).catch(() => undefined);
    await closeHarness(h);
  }, 180_000);

  let first: string;
  let start: Awaited<ReturnType<typeof snapshot>>;

  it('Void: the match is taken back as if it never happened; level-up and rank-up rewards stay', async () => {
    start = await snapshot(A);
    first = await duel(0, { a: WIN, b: LOSE });
    const shown = await result(A, first);
    const paid = await snapshot(A);
    // paid: promoted to Ameer I, Captain Level 2, RC, boards, Crew EXP
    expect(shown.outcome).toBe('win');
    expect(paid.rank).toEqual({
      rank: AMEER,
      subTier: 1,
      rankXp: 0,
      peak: AMEER,
    });
    expect(paid.profileRank).toBe(AMEER);
    expect(paid.level).toBe(2);
    expect(paid.lxp).toBe(start.lxp + shown.lxp.granted);
    expect(paid.crewExp).toBe(start.crewExp + shown.exp.final);
    expect(paid.boards.season - start.boards.season).toBe(shown.rxp.total);
    expect(paid.stats.matches).toBe(1);
    const got = await rewards(A);
    expect(got.promoRc).toHaveLength(1);
    expect(got.levels).toEqual([2]);

    const res = await decide(await flag(A, first), 'void');
    expect(res.status).toBe(200);
    expect(res.body.data.reclaim).toEqual({
      rc_owed: shown.rc.granted,
      rc_taken: shown.rc.granted,
      rc_short: 0,
      at: expect.any(String),
      lxp_owed: shown.lxp.granted,
      lxp_taken: shown.lxp.granted,
      rxp_owed: 20, // 730 → Ameer I 0 (the rest was dropped at the promotion)
      rxp_taken: 20,
      rxp_returned: 0,
      exp_owed: shown.exp.final,
      exp_taken: shown.exp.final,
      level_before: 2,
      level_after: 1,
      season_id: expect.any(Number),
      rank_before: { rank: 'ameer', sub_tier: 1, rank_xp: 0 },
      rank_after: { rank: 'fursan', sub_tier: 3, rank_xp: 730 },
      pending: [],
    });

    const after = await snapshot(A);
    expect(after).toEqual({ ...start, rc: paid.rc - shown.rc.granted });
    expect(after.rankApi).toEqual(start.rankApi); // the Redis copy too
    expect(after.stats.matches).toBe(0);
    // the rewards stay
    const kept = await rewards(A);
    expect(kept.keys).toEqual(got.keys);
    expect(kept.debits).toEqual([
      ['LXP', shown.lxp.granted],
      ['RC', shown.rc.granted],
    ]);

    // Match History keeps the row, with nothing earned.
    const history = await request(h.server)
      .get('/profile/history?mode=duel&source=matchmaking')
      .set(auth(A));
    expect(history.body.data.rows).toEqual([
      expect.objectContaining({ match_id: first, drift_pts: 0, rxp: 0, rc: 0 }),
    ]);
    // The boards' match count (minimum matches) leaves it out.
    const counts = await h.app
      .get(LadderSourceRepository)
      .rankedMatchCounts(new Date(0), new Date('2100-01-01'), [A.mongoId]);
    expect(counts.get(A.mongoId) ?? 0).toBe(0);
  }, 240_000);

  it('the amounts are in the audit row and in the Captain’s history', async () => {
    const [onFlag, onPlayer] = await Promise.all(
      [`anti_cheat_flag:${flagIds[0]}`, `player:${A.playerId}`].map((target) =>
        col('admin_audit_log').findOne({ target }),
      ),
    );
    for (const row of [onFlag, onPlayer])
      expect((row as any).after.reclaim).toMatchObject({
        rxp_taken: 20,
        level_after: 1,
        rank_after: { rank: 'fursan' },
      });
  }, 60_000);

  it('a second decision takes nothing twice', async () => {
    const before = await snapshot(A);
    expect((await decide(flagIds[0], 'void')).status).toBe(409);
    const again = await decide(flagIds[0], 'reclaim');
    expect(again.status).toBe(200);
    expect(again.body.data.reclaim).toMatchObject({
      rc_short: 0,
      rxp_taken: 20,
      pending: [],
    });
    expect(await snapshot(A)).toEqual(before);
    expect((await rewards(A)).debits).toHaveLength(2);
  }, 120_000);

  let second: string;
  it('Ameer and Level 2 reached again in the season: no second 200 RC, item or level reward', async () => {
    const before = await snapshot(A);
    const had = await rewards(A);
    second = await duel(15 * 60 * SEC, { a: WIN, b: LOSE });
    const shown = await result(A, second);
    const now = await snapshot(A);
    expect(now.rank).toMatchObject({ rank: AMEER, subTier: 1, rankXp: 0 });
    expect(now.level).toBe(2);
    const has = await rewards(A);
    expect(has.keys.filter((k) => /^(rank_|level_up:)/.test(k))).toEqual(
      had.keys.filter((k) => /^(rank_|level_up:)/.test(k)),
    );
    expect(has.promoRc).toHaveLength(1);
    expect(has.levels).toEqual([2]);
    expect(shown.progress.rank_reward).toBeNull();
    // the voided win is not part of the win streak
    const doc = (await col('matches').findOne({
      _id: new Types.ObjectId(second),
    }))!;
    expect(
      doc.participants.find((p: any) => String(p.userId) === A.mongoId)
        .settlement.streakAfter,
    ).toBe(1);
    // Everything the RC moved by is the match RC and other first-time rewards.
    const credits = await col('wallet_transactions')
      .find({
        userId: oid(A),
        currency: 'RC',
        direction: 'CREDIT',
        idempotencyKey: { $regex: '^(rank_promo|level_up)' },
      })
      .toArray();
    expect(credits).toHaveLength(
      new Set(credits.map((c) => c.idempotencyKey)).size,
    );
    expect(now.rc - before.rc).toBeGreaterThanOrEqual(shown.rc.granted);
  }, 240_000);

  it('a part that fails is named; the decision stands and Reclaim finishes it', async () => {
    const before = await snapshot(A);
    const shown = await result(A, second);
    const broken = jest
      .spyOn(h.app.get(MatchPlayerDataService), 'markVoided')
      .mockRejectedValueOnce(new Error('bf69: mongo down'));
    const id = await flag(A, second);
    const res = await decide(id, 'void');
    broken.mockRestore();
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).toContain('REVERSAL_INCOMPLETE');
    const half = await snapshot(A);
    expect(half.rank.rank).toBe(FURSAN);
    expect(half.rc).toBe(before.rc - shown.rc.granted);
    expect(half.stats.matches).toBe(1);

    const done = await decide(id, 'reclaim');
    expect(done.status).toBe(200);
    expect(done.body.data.reclaim).toMatchObject({
      rc_taken: shown.rc.granted,
      lxp_taken: shown.lxp.granted,
      rxp_taken: 20,
      exp_taken: shown.exp.final,
      pending: [],
    });
    const after = await snapshot(A);
    expect(after).toEqual({ ...half, stats: start.stats });
    expect(after.boards).toEqual(start.boards);
    expect(after.crewExp).toBe(start.crewExp);
  }, 120_000);

  it('RC and LXP already gone: never below 0; the rest of the RC is taken later', async () => {
    const id = await duel(30 * 60 * SEC, { a: WIN, b: LOSE });
    const shown = await result(A, id);
    await setUser(A, { totalRc: 5 });
    const f = await flag(A, id);
    const res = await decide(f, 'reclaim');
    expect(res.status).toBe(200);
    expect(res.body.data.reclaim).toMatchObject({
      rc_taken: 5,
      rc_short: shown.rc.granted - 5,
      lxp_taken: shown.lxp.granted,
      rxp_taken: 20,
    });
    expect((await snapshot(A)).rc).toBe(0);
    await setUser(A, { totalRc: 1_000 });
    const rest = await decide(f, 'reclaim');
    expect(rest.body.data.reclaim).toMatchObject({
      rc_taken: shown.rc.granted,
      rc_short: 0,
      rxp_taken: 20,
    });
    expect(await snapshot(A)).toEqual({
      ...start,
      rc: 1_000 - (shown.rc.granted - 5),
    });
  }, 240_000);

  it('a held match was never paid: void changes nothing', async () => {
    const before = await snapshot(A);
    const id = await duel(
      45 * 60 * SEC,
      { a: WIN, b: LOSE },
      { aBadHud: true },
    );
    const match = (await col('matches').findOne({
      _id: new Types.ObjectId(id),
    }))!;
    const mine = match.participants.find(
      (p: any) => String(p.userId) === A.mongoId,
    );
    expect(mine.settlement.state).toBe('held');
    const held = await snapshot(A);
    expect(held.rank).toEqual(before.rank);
    expect(held.lxp).toBe(before.lxp);
    const res = await decide(await flag(A, id), 'void');
    expect(res.status).toBe(200);
    expect(res.body.data.reclaim).toBeNull();
    expect(await snapshot(A)).toEqual(held);
  }, 240_000);

  it('Training: the All-Time Best falls back to the best of the other sessions', async () => {
    const session = (best: number) => ({
      _id: new Types.ObjectId(),
      mode: 'training',
      ranked: false,
      status: 'settled',
      fusionSession: `fs-bf69-tr-${best}-${Date.now()}`,
      startedAt: clock.value,
      endedAt: clock.value,
      participants: [
        {
          slot: 0,
          userId: oid(B),
          ticketId: `bf69-tr-${best}`,
          settlement: {
            state: 'settled',
            paid: true,
            settledAt: clock.value,
            steps: [],
            result: {
              exp: { final: 0 },
              rxp: null,
              stats: { best_single_drift: best },
            },
          },
        },
      ],
      rev: 0,
      createdAt: new Date(),
    });
    const [top, other] = [session(9_000), session(5_000)];
    matchIds.push(String(top._id), String(other._id));
    await col('matches').insertMany([top, other]);
    await col('training_bests').insertOne({
      userId: oid(B),
      bestSingleDrift: 9_000,
      matchId: top._id,
    });
    const best = async () => {
      const row = (await col('training_bests').findOne({ userId: oid(B) }))!;
      return [row.bestSingleDrift, row.matchId && String(row.matchId)];
    };
    const f = await flag(B, String(top._id));
    expect((await decide(f, 'void')).status).toBe(200);
    expect(await best()).toEqual([5_000, String(other._id)]);
    expect((await decide(f, 'reclaim')).status).toBe(200);
    expect(await best()).toEqual([5_000, String(other._id)]);
    const g = await flag(B, String(other._id));
    expect((await decide(g, 'void')).status).toBe(200);
    expect(await best()).toEqual([0, null]);
  }, 120_000);

  it('Suspend on a match that cost RXP: the RXP is given back, the rest is taken', async () => {
    // Same rank above Saqr (no low-rank cushion), 5 RXP into the sub-tier.
    await place(A, FURSAN, 2, 5);
    await place(B, FURSAN, 2, 5);
    const before = await snapshot(B);
    const id = await duel(60 * 60 * SEC, { a: WIN, b: run(4, 94) });
    const shown = await result(B, id);
    const lost = await snapshot(B);
    expect(shown.outcome).toBe('loss');
    expect(lost.rank).toMatchObject({ rank: FURSAN, subTier: 1 });
    const cost = 750 + 5 - lost.rank.rankXp;
    const res = await decide(await flag(B, id), 'suspend', {
      permanent: false,
      duration_days: 1,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.reclaim).toMatchObject({
      rc_taken: shown.rc.granted,
      lxp_taken: shown.lxp.granted,
      rxp_owed: 0,
      rxp_taken: 0,
      rxp_returned: cost,
      rank_after: { rank: 'fursan', sub_tier: 2, rank_xp: 5 },
      pending: [],
    });
    const row = await rankRow(B);
    expect([row.rank, row.subTier, row.rankXp]).toEqual([FURSAN, 2, 5]);
    const user = (await col('users').findOne({ _id: oid(B) }))!;
    expect(user.totalXp ?? 0).toBe(before.lxp);
    const board = await col('leaderboard')
      .find({ userId: oid(B) })
      .toArray();
    expect(board.reduce((n, r) => n + (r.seasonRankXp ?? 0), 0)).toBe(
      before.boards.season,
    );
    // the winner's own result is not touched
    expect((await result(A, id)).status).toBe('settled');
  }, 240_000);
});
