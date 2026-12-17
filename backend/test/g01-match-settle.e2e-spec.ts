/**
 * G01 match core against the development Mongo + Redis (full app, guest
 * accounts, real HTTP: play session → ticket → start → signed telemetry →
 * finish → server settlement → ledger). The clock is virtual so a match
 * takes no wall time.
 * - Drift Duel worked examples (Drift Duel › Examples, Base pay 2026-10-21):
 *   A 93 EXP → 28 RC on the 3rd straight win of the session and the first
 *   Duel of the Riyadh day; B 28 EXP → 15 RC; session streak and EB-01 per
 *   Riyadh day; RXP through the rank engine; rows in the ledger.
 * - Elimination worked examples (A 1st 26 RC, B 3rd 13 RC, C 5th 11 RC)
 *   with server cuts; the live cut endpoint agrees.
 * - quit / disconnect / voided / held, idempotent re-settle, bot fill,
 *   Training LXP with the 150/day cap.
 * Guests, matches, telemetry, ledger rows, counters and bot accounts made
 * here are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=g01-match-settle --testPathIgnorePatterns=prod-live-api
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
import {
  batches,
  drive,
  type DriveSegment,
} from './utils/telemetry-fixture.builder';
import { ClockService } from '../src/modules/clock/clock.service';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { RANK_NAMES } from '../src/modules/config/keys/rank.schema';
import { ScoringService } from '../src/modules/scoring/scoring.service';
import { MatchTelemetryRepository } from '../src/modules/telemetry/repositories/match-telemetry.repository';
import {
  MatchSettleService,
  MAX_SETTLE_ATTEMPTS,
  SETTLE_STALE_MS,
} from '../src/modules/match-settle/match-settle.service';
import { MatchRepository } from '../src/modules/match/repositories/match.repository';
import type { Samples } from '../src/modules/scoring/scoring.types';

const SEC = 1000;
const TICKS = { duel: 2_400, elim: 6_000 };
/**
 * 2026-11-03 23:20 Asia/Riyadh: matches 1–2 before midnight, match 3 after.
 * A fixed day before Season 1 on purpose: no Battle Pass and no live events.
 */
const T0 = new Date('2026-11-03T20:20:00.000Z');

type Ticket = {
  ticket: string;
  telemetry_key: string;
  claims: Record<string, any>;
};

type Drift = { s: number; kmh: number; deg: number };

/**
 * Builds a physically plausible drive: drifts at a held speed, ≥ 1 s at 5°
 * between drifts, and speed changes ramped at 2 km/h per tick (11 m/s², under
 * the anti-cheat acceleration and implied-collision limits).
 */
class Track {
  readonly segs: DriveSegment[] = [];
  ticks = 0;
  private kmh: number | null = null;

  private push(seg: DriveSegment) {
    this.segs.push(seg);
    this.ticks += seg.ticks;
  }

  /** Straight (5°) ticks that move the speed to `to`; returns how many. */
  private rampTo(to: number): number {
    if (this.kmh === null) {
      this.kmh = to;
      return 0;
    }
    const from = this.kmh;
    const n = Math.ceil(Math.abs(to - from) / 2);
    for (let i = 1; i <= n; i++) {
      this.push({
        ticks: 1,
        kmh: Math.round((from + ((to - from) * i) / n) * 10) / 10,
        deg: 5,
      });
    }
    this.kmh = to;
    return n;
  }

  drift(d: Drift): this {
    if (this.ticks > 0) {
      const ramp = this.rampTo(d.kmh);
      if (ramp < 20) this.push({ ticks: 20 - ramp, kmh: d.kmh, deg: 5 });
    } else {
      this.kmh = d.kmh;
    }
    this.push({ ticks: Math.round(d.s * 20), kmh: d.kmh, deg: d.deg });
    return this;
  }

  /** Cruises straight at the current speed up to `tick`. */
  padTo(tick: number): this {
    if (this.kmh === null) this.kmh = 60;
    if (tick > this.ticks)
      this.push({ ticks: tick - this.ticks, kmh: this.kmh, deg: 5 });
    return this;
  }
}

/** Drifts with straights between them, padded to `total` ticks. */
function recipe(drifts: Drift[], total: number): DriveSegment[] {
  const t = new Track();
  drifts.forEach((d) => t.drift(d));
  return t.padTo(total).segs;
}

/** Elimination: the drifts of each window start in that window (windows end at 2:00, 3:00, 4:00, 5:00). */
function elimRecipe(perWindow: Drift[][]): DriveSegment[] {
  const bounds = [0, 2_400, 3_600, 4_800, 6_000];
  const t = new Track();
  perWindow.forEach((drifts, w) => {
    t.padTo(bounds[w] + 20);
    drifts.forEach((d) => t.drift(d));
    if (t.ticks > bounds[w + 1]) throw new Error(`window ${w + 1} overflows`);
  });
  return t.padTo(6_000).segs;
}

/** G06 result cards: every standings row carries the seat's equipped identity and car (ids -1 / null = none). */
function expectCardIdentity(r: any): void {
  for (const s of r.standings) {
    for (const k of ['photo_id', 'photo_frame_id', 'name_frame_id'])
      expect(Number.isInteger(s[k]) && s[k] >= -1).toBe(true);
    if (s.title !== null)
      expect(s.title).toEqual({
        id: expect.any(Number),
        name: expect.any(String),
      });
    if (s.car !== null)
      expect(s.car).toMatchObject({
        car_id: expect.any(Number),
        name: expect.any(String),
      });
  }
  expect(r.blank_art).toEqual({
    photo: expect.any(String),
    photo_frame: expect.any(String),
  });
  // the Captain this result belongs to (the Training / Drift Club summary card has no standings row)
  for (const k of ['photo_id', 'photo_frame_id', 'name_frame_id'])
    expect(Number.isInteger(r.identity[k]) && r.identity[k] >= -1).toBe(true);
}

describe('G01 match core (e2e)', () => {
  let h: E2eHarness;
  let settle: MatchSettleService;
  const scoring = new ScoringService();
  const clock = { value: T0 };
  const matchIds: string[] = [];
  const startedAt = new Date();
  let fusionSeq = 0;
  let reqSeq = 0;

  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);

  /** G02: auto Duel / Elimination matches come from the queue (QUEUE_REQUIRED). */
  async function queued(
    mode: 'drift_duel' | 'elimination',
    fusion: string,
    players: GuestSession[],
    aiFill = 0,
  ): Promise<void> {
    const anchor = await h.app
      .get(MatchRosterService)
      .human(players[0].mongoId, 0);
    await h.app.get(MatchService).createQueued({
      mode,
      fusionSession: fusion,
      reserved: players.map((p) => p.mongoId),
      aiFill,
      botRank: anchor.rank,
    });
  }
  const at = (ms: number) => {
    clock.value = new Date(T0.getTime() + ms);
  };
  const auth = (s: GuestSession) => ({
    Authorization: `Bearer ${s.accessToken}`,
  });
  const sessions = new Map<string, string>();

  async function openSession(s: GuestSession, reason = 'cold_start') {
    const res = await request(h.server)
      .post('/play-sessions')
      .set(auth(s))
      .send({ reason });
    expect(res.status).toBeLessThan(300);
    sessions.set(s.mongoId, res.body.data.play_session_id);
  }

  async function ticket(
    s: GuestSession,
    body: Record<string, unknown>,
  ): Promise<Ticket> {
    const res = await request(h.server)
      .post('/matches/tickets')
      .set(auth(s))
      .send({
        request_id: `7f1c2c5e-3c1a-4b7e-9a4f-${(Date.now() * 100 + ++reqSeq).toString(16).slice(-12).padStart(12, '0')}`,
        play_session_id: sessions.get(s.mongoId),
        client_build: 120,
        ...body,
      });
    if (res.status !== 200) {
      throw new Error(`ticket ${res.status} ${JSON.stringify(res.body)}`);
    }
    if (!matchIds.includes(res.body.data.claims.match_id)) {
      matchIds.push(res.body.data.claims.match_id);
    }
    return res.body.data;
  }

  const post = (s: GuestSession, t: Ticket, path: string, body: object = {}) =>
    request(h.server)
      .post(`/matches/${t.claims.match_id}/${path}`)
      .set(auth(s))
      .set('x-match-ticket', t.ticket)
      .send(body);

  /** Sends the signed chain's batches whose first tick is in [from, upToTick). */
  async function stream(
    s: GuestSession,
    t: Ticket,
    samples: Samples,
    opts: { badHud?: boolean; from?: number; upToTick?: number } = {},
  ) {
    const chain = batches(t as never, samples, {
      extra: opts.badHud
        ? (i) => ({ hud: { points_total: 1_000_000 * (i + 1) } })
        : undefined,
    });
    for (const batch of chain) {
      if (batch.tick_start < (opts.from ?? 0)) continue;
      if (opts.upToTick !== undefined && batch.tick_start >= opts.upToTick)
        break;
      const res = await request(h.server)
        .post(`/matches/${t.claims.match_id}/telemetry`)
        .set(auth(s))
        .set('x-match-ticket', t.ticket)
        .set('content-type', 'application/json')
        .send(JSON.stringify(batch));
      expect(res.status).toBe(200);
    }
  }

  const pointsOf = (samples: Samples) =>
    scoring.scoreBatches([
      { tick_start: 0, tick_count: samples.px.length, samples },
    ]).stats.drift_points;

  const finish = (
    s: GuestSession,
    t: Ticket,
    samples: Samples | null,
    exit = 'finished',
  ) =>
    post(s, t, 'finish', {
      exit,
      last_seq: -1,
      client_summary: {
        drift_points: samples ? pointsOf(samples) : 0,
        longest_drift_ms: 0,
        peak_drift_speed_dkmh: 0,
        best_single_drift: 0,
      },
    });

  const result = async (s: GuestSession, matchId: string) => {
    const res = await request(h.server)
      .get(`/matches/${matchId}/result`)
      .set(auth(s));
    expect(res.status).toBe(200);
    return res.body.data;
  };

  const ledger = (s: GuestSession, matchId: string) =>
    h.connection
      .collection('wallet_transactions')
      .find({ userId: oid(s), referenceId: matchId })
      .toArray();

  /** Tycoon #13 (BF28): the Index on each Income line, each rounded down. */
  const rcPaid = (rc: any) => {
    const line = (n: number) => Math.floor(n * rc.prosperity_index + 1e-9);
    const paid = line(rc.from_exp) + line(rc.base_pay);
    expect(rc.from_exp_paid).toBe(line(rc.from_exp));
    expect(rc.base_pay_paid).toBe(line(rc.base_pay));
    expect(rc.from_exp_paid + rc.base_pay_paid).toBe(paid);
    return paid;
  };

  /** Two players race a Duel from `offsetMs`; returns the match id. */
  async function duel(
    offsetMs: number,
    a: { s: GuestSession; drive: DriveSegment[] },
    b: { s: GuestSession; drive: DriveSegment[] },
    opts: {
      bQuitAtTick?: number;
      bDropAtTick?: number;
      bHud?: boolean;
      /** BF22: A ends early at this second (after B's 90 s ran out). */
      aFinishAtS?: number;
    } = {},
  ): Promise<string> {
    at(offsetMs);
    const fusion = `fs-g01-${Date.now().toString(36)}-${++fusionSeq}`;
    await queued('drift_duel', fusion, [a.s, b.s]);
    const ta = await ticket(a.s, {
      mode: 'drift_duel',
      room_kind: 'auto',
      fusion_session: fusion,
    });
    const tb = await ticket(b.s, {
      mode: 'drift_duel',
      room_kind: 'auto',
      fusion_session: fusion,
    });
    expect(
      (await post(a.s, ta, 'start', { ai_fill: 0 })).body.data.status,
    ).toBe('live');
    const sa = drive(a.drive, { x: 0 });
    const sb = drive(b.drive, { x: 5_000_000 });
    const id = ta.claims.match_id as string;

    if (opts.bQuitAtTick !== undefined) {
      at(offsetMs + (opts.bQuitAtTick / 20) * SEC + SEC);
      await stream(b.s, tb, sb, { upToTick: opts.bQuitAtTick });
      const cut = drive(b.drive, { x: 5_000_000 });
      for (const k of Object.keys(cut))
        (cut as any)[k] = (cut as any)[k].slice(0, opts.bQuitAtTick);
      expect((await finish(b.s, tb, cut, 'quit')).status).toBe(202);
    }
    if (opts.bDropAtTick !== undefined) {
      at(offsetMs + (opts.bDropAtTick / 20) * SEC + SEC);
      await stream(b.s, tb, sb, { upToTick: opts.bDropAtTick });
    }
    at(offsetMs + (opts.aFinishAtS ?? 121) * SEC);
    await stream(a.s, ta, sa, {
      upToTick:
        opts.aFinishAtS !== undefined ? opts.aFinishAtS * 20 : undefined,
    });
    if (opts.bQuitAtTick === undefined && opts.bDropAtTick === undefined) {
      await stream(b.s, tb, sb, { badHud: opts.bHud });
    }
    expect((await finish(a.s, ta, sa)).status).toBe(202);
    if (opts.bQuitAtTick === undefined && opts.bDropAtTick === undefined) {
      expect((await finish(b.s, tb, sb)).status).toBe(202);
    } else if (opts.bDropAtTick !== undefined) {
      // No return within 90 s: the deadline (end + 60 s) marks B disconnected.
      at(offsetMs + 182 * SEC);
      await h.app.get(MatchService).processDeadline(id);
    }
    await settleNow(id);
    return id;
  }

  /** Settles now; the BullMQ worker may have claimed it first, so wait for it. */
  async function settleNow(id: string) {
    await settle.settleMatch(id);
    for (let i = 0; i < 120; i++) {
      const m = await h.connection
        .collection('matches')
        .findOne(
          { _id: new Types.ObjectId(id) },
          { projection: { status: 1 } },
        );
      if (m?.status === 'settled') return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`match ${id} did not settle`);
  }

  // Recipes (Drift Duel › Examples; 158 km/h × 85° = 100 pts/s, 94 km/h × 85° = 75, 50 km/h × 20° = 20).
  const DD_A = recipe(
    [
      { s: 38, kmh: 158, deg: 85 },
      { s: 21, kmh: 158, deg: 85 },
      { s: 21, kmh: 158, deg: 85 },
    ],
    TICKS.duel,
  );
  const DD_B = recipe(
    [
      { s: 12, kmh: 94, deg: 85 },
      { s: 12, kmh: 94, deg: 85 },
      { s: 12, kmh: 94, deg: 85 },
      { s: 12, kmh: 94, deg: 85 },
      { s: 10, kmh: 50, deg: 20 },
      { s: 10, kmh: 50, deg: 20 },
    ],
    TICKS.duel,
  );
  const DD_5000 = recipe([{ s: 50, kmh: 158, deg: 85 }], TICKS.duel);

  let A: GuestSession;
  let B: GuestSession;
  /** Crew EXP R14: A leads a Crew, so A's Auto match EXP lands on it. */
  let crewId: string;
  const crewExp = async () =>
    (await h.connection
      .collection('crews')
      .findOne({ _id: new Types.ObjectId(crewId) }))!.crewExp ?? 0;

  beforeAll(async () => {
    // Hundreds of virtual-time requests per minute: lift the global HTTP throttler.
    jest
      .spyOn(ThrottlerBehindProxyGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    h = await createE2eHarness();
    jest
      .spyOn(h.app.get(ClockService), 'now')
      .mockImplementation(() => clock.value);
    // Telemetry expires 30 days after the (virtual) match and T0 is older than
    // that: without this the database deletes the batches mid-test. afterAll
    // removes them.
    const telemetry = h.app.get(MatchTelemetryRepository);
    const insert = telemetry.insert.bind(telemetry);
    jest
      .spyOn(telemetry, 'insert')
      .mockImplementation((row) => insert({ ...row, expireAt: null }));
    // A virtual 2-minute match is streamed in a burst: lift the 5 req/s telemetry throttle.
    jest.spyOn(h.redis, 'checkRateLimit').mockResolvedValue(true);
    // The dev Redis is shared: another server's match-deadline worker would run
    // these virtual-time (past) deadlines on the real clock and cancel the
    // queued match (QUEUE_REQUIRED) or end it mid-test (exit `disconnected`).
    // Deadlines here are driven by hand (processDeadline).
    jest
      .spyOn(h.app.get(MatchDeadlineScheduler), 'schedule')
      .mockResolvedValue(undefined);
    settle = h.app.get(MatchSettleService);
    A = await h.auth('g01-a');
    B = await h.auth('g01-b');
    at(0);
    await openSession(A);
    await openSession(B);
    const tag = String(Date.now()).slice(-3);
    const crew = await request(h.server)
      .post('/crew')
      .set(auth(A))
      .send({ name: `G01 Crew ${tag}`, tag: `G${tag}`, visibility: 0 });
    expect(crew.status).toBe(201);
    crewId = String(crew.body.data.id);
  }, 180_000);

  afterAll(async () => {
    jest.restoreAllMocks();
    if (!h) return;
    // Deadline jobs of these virtual-time matches would sit in the queue for days.
    const deadlines = new Queue('match-deadline', {
      connection: h.app.get<Redis>(BULLMQ_REDIS),
    });
    for (const m of matchIds) {
      for (const kind of ['start', 'end']) {
        await deadlines.remove(`${m}-${kind}`).catch(() => undefined);
      }
    }
    await deadlines.close();
    const ids = matchIds.map((m) => new Types.ObjectId(m));
    const users = h.cleanup.getUserIds().map((u) => new Types.ObjectId(u));
    const bots = await h.connection
      .collection('bot_accounts')
      .find({ createdAt: { $gte: startedAt } })
      .toArray();
    const botUsers = bots.map((b) => b.userId as Types.ObjectId);
    for (const u of botUsers) h.cleanup.trackUser(String(u));
    await Promise.all([
      h.connection.collection('matches').deleteMany({ _id: { $in: ids } }),
      h.connection
        .collection('match_telemetry')
        .deleteMany({ matchId: { $in: ids } }),
      h.connection
        .collection('anti_cheat_flags')
        .deleteMany({ matchId: { $in: ids } }),
      h.connection
        .collection('match-history')
        .deleteMany({ _id: { $in: ids } }),
      h.connection
        .collection('wallet_transactions')
        .deleteMany({ userId: { $in: [...users, ...botUsers] } }),
      h.connection
        .collection('daily_counters')
        .deleteMany({ userId: { $in: users } }),
      h.connection
        .collection('play_sessions')
        .deleteMany({ userId: { $in: users } }),
      h.connection
        .collection('mission-progress')
        .deleteMany({ userId: { $in: users } }),
      h.connection
        .collection('training_bests')
        .deleteMany({ userId: { $in: users } }),
      h.connection
        .collection('crew-season-scores')
        .deleteMany({ userId: { $in: users } }),
      // BF37: the e2e Captains' Recent Players rows (both sides)
      h.connection.collection('recent-players').deleteMany({
        $or: [{ userId: { $in: users } }, { recentPlayerId: { $in: users } }],
      }),
      ...(crewId
        ? [
            h.connection
              .collection('crews')
              .deleteMany({ _id: new Types.ObjectId(crewId) }),
            h.connection
              .collection('crew-members')
              .deleteMany({ crewId: new Types.ObjectId(crewId) }),
            h.connection
              .collection('crew-season-scores')
              .deleteMany({ crewId: new Types.ObjectId(crewId) }),
          ]
        : []),
      h.connection
        .collection('bot_accounts')
        .deleteMany({ _id: { $in: bots.map((b) => b._id) } }),
    ]).catch(() => undefined);
    await closeHarness(h);
  }, 180_000);

  it('Drift Duel examples: A 93 EXP → 28 RC (3rd straight win, first Duel of the day), B 28 EXP → 15 RC', async () => {
    // Match 1 (Riyadh day 1, 23:20): A wins (streak 1, first Duel today).
    const m1 = await duel(0, { s: A, drive: DD_A }, { s: B, drive: DD_5000 });
    const r1 = await result(A, m1);
    expect(r1).toMatchObject({
      status: 'settled',
      outcome: 'win',
      position: 1,
    });
    expect(r1.exp.final).toBe(16 + 10 + 12 + 30 + 0 + 15);
    expect(r1.rc).toMatchObject({ from_exp: 16, base_pay: 10, base: 26 });
    // G06 progress block: a new Captain, L1 0 / 100 → +83 LXP, first Duel win = ACH-001 Bronze.
    expect(r1.progress.level.before).toMatchObject({
      level: 1,
      xp: 0,
      need: 100,
      is_max: false,
    });
    expect(r1.progress.level.after.total_xp).toBe(r1.lxp.granted);
    expect(r1.progress.level.ups).toEqual(
      r1.lxp.granted >= 100 ? [expect.objectContaining({ level: 2 })] : [],
    );
    const ach1 = r1.progress.achievements.find((a: any) => a.id === 'ACH-001');
    expect(ach1).toMatchObject({
      before: 0,
      after: 1,
      tier_before: 0,
      tier_after: 1,
    });
    expect(ach1.grants).toEqual([expect.objectContaining({ tier: 1 })]);
    expect(Array.isArray(r1.progress.missions)).toBe(true);
    expect(r1.progress).toMatchObject({ rank_reward: null, bpxp: null });
    expect(r1.standings.map((s: any) => [s.rank, s.bot])).toEqual([
      ['salik', false],
      ['salik', false],
    ]);
    expectCardIdentity(r1);

    // Match 2 (23:35): A's 2nd straight win; B drives example B (loss, not first today).
    const m2 = await duel(
      15 * 60 * SEC,
      { s: A, drive: DD_A },
      { s: B, drive: DD_B },
    );
    const b2 = await result(B, m2);
    expect(b2.stats).toMatchObject({
      drift_points: 4_000,
      longest_drift_ms: 12_000,
      peak_drift_speed_dkmh: 940,
    });
    expect(b2.exp.lines.map((l: any) => [l.id, l.exp])).toEqual([
      ['DP-01', 8],
      ['DP-02', 6],
      ['DP-03', 4],
      ['MO-01', 10],
      ['MO-02', 0],
      ['EB-01', 0],
    ]);
    expect(b2.exp.final).toBe(28);
    expect(b2.rc).toMatchObject({ from_exp: 5, base_pay: 10, base: 15 });
    expect(b2.rc.granted).toBe(rcPaid(b2.rc));
    expect(b2.lxp.base).toBe(28);

    // Match 3 (00:01 Riyadh, day 2, same play session): A's 3rd straight win + first Duel of the new day.
    const m3 = await duel(
      41 * 60 * SEC,
      { s: A, drive: DD_A },
      { s: B, drive: DD_5000 },
    );
    const a3 = await result(A, m3);
    expect(a3.stats).toMatchObject({
      drift_points: 8_000,
      longest_drift_ms: 38_000,
      peak_drift_speed_dkmh: 1_580,
    });
    expect(a3.exp.lines.map((l: any) => [l.id, l.exp])).toEqual([
      ['DP-01', 16],
      ['DP-02', 10],
      ['DP-03', 12],
      ['MO-01', 30],
      ['MO-02', 10],
      ['EB-01', 15],
    ]);
    expect(a3.exp.final).toBe(93);
    expect(a3.rc).toMatchObject({ from_exp: 18, base_pay: 10, base: 28 });
    expect(a3.rc.granted).toBe(rcPaid(a3.rc));
    expect(a3.lxp).toMatchObject({ base: 93 });
    // Level bar: before + granted LXP = after; every level reached is listed with its payout.
    const lv = a3.progress.level;
    expect(lv.after.total_xp - lv.before.total_xp).toBe(a3.lxp.granted);
    expect(lv.ups.map((u: any) => u.level)).toEqual(
      Array.from(
        { length: lv.after.level - lv.before.level },
        (_, i) => lv.before.level + 1 + i,
      ),
    );
    for (const u of lv.ups) expect(u.rc).toBeGreaterThan(0);

    // Ledger: one RC + one LXP row per match, keyed m:{match}:{user}:{asset}.
    const rows = await ledger(A, m3);
    const rc = rows.filter((r) => r.currency === 'RC');
    const lxp = rows.filter((r) => r.currency === 'LXP');
    expect(rc).toHaveLength(1);
    expect(rc[0]).toMatchObject({
      source: 'match',
      base: 28,
      idempotencyKey: `m:${m3}:${A.mongoId}:RC`,
    });
    expect(lxp).toHaveLength(1);
    expect(lxp[0]).toMatchObject({ source: 'match', base: 93 });

    // RXP through the rank engine (win vs same rank: BASE 25, DP 8,000 vs 5,000 = +10, SD 3,800 = +8, SP 158 = +3, ST 3 = +10).
    expect(a3.rxp.total).toBe(25 + 10 + 8 + 3 + 10);
    expect(a3.rxp.lines.map((l: any) => l.id)).toEqual([
      'BASE',
      'DP',
      'SINGLE_DRIFT',
      'SPEED',
      'STREAK',
    ]);
    // Profile/history rows come from the server (T30/T31).
    const row = await h.connection
      .collection('match-player-data')
      .findOne({ userId: oid(A), matchId: new Types.ObjectId(m3) });
    expect(row).toMatchObject({
      settled: true,
      position: 1,
      driftScore: 8_000,
      coins: a3.rc.granted,
      xp: a3.lxp.granted,
      rankXP: a3.rxp.total,
    });

    // BF53 · QA TC-163 / 166: the settled Duels are in SOC-07 Match History,
    // newest first, with the post-match numbers, and Statistics counts the
    // same matches.
    const history = await request(h.server)
      .get('/profile/history?mode=duel&source=matchmaking')
      .set(auth(A));
    expect(history.status).toBe(200);
    expect(history.body.data.rows).toHaveLength(3);
    expect(history.body.data.rows[0]).toMatchObject({
      match_id: m3,
      result: 'win',
      position: 1,
      players: 2,
      drift_pts: 8_000,
      rxp: a3.rxp.total,
      rc: a3.rc.granted,
      friendly: false,
    });
    const stats = await request(h.server)
      .get(`/profile/${A.playerId}/stats?mode=duel&season=all`)
      .set(auth(A));
    expect(stats.status).toBe(200);
    expect(JSON.stringify(stats.body.data)).toContain('"matches":3');

    // Crew EXP R14: the Crew holds A's final EXP of the three Auto Duels.
    const a2 = await result(A, m2);
    expect(await crewExp()).toBe(r1.exp.final + a2.exp.final + a3.exp.final);
  }, 300_000);

  it('re-settling (job retry, stale claim) pays nothing twice', async () => {
    const id = matchIds[0];
    const before = await ledger(A, id);
    const shown = await result(A, id);
    const crewBefore = await crewExp();
    await settle.settleMatch(id);
    // Simulate a crashed worker: back to `scoring`, participant stuck in `settling`.
    await h.connection.collection('matches').updateOne(
      { _id: new Types.ObjectId(id) },
      {
        $set: {
          status: 'scoring',
          scoringAt: new Date(0),
          'participants.$[].settlement.state': 'settling',
          'participants.$[].settlement.claimedAt': new Date(0),
        },
      },
    );
    await settle.settleMatch(id);
    const after = await ledger(A, id);
    // Crew EXP is a claimed step too: the retry adds nothing.
    expect(await crewExp()).toBe(crewBefore);
    expect(after.map((r) => String(r._id)).sort()).toEqual(
      before.map((r) => String(r._id)).sort(),
    );
    const states = (await h.connection
      .collection('matches')
      .findOne({ _id: new Types.ObjectId(id) }))!;
    expect(states.status).toBe('settled');
    expect(states.participants.map((p: any) => p.settlement.state)).toEqual([
      'settled',
      'settled',
    ]);
    // G06: the post-match block survives the retry (levels / achievements not lost or re-counted).
    expect((await result(A, id)).progress).toEqual(shown.progress);
  }, 120_000);

  it('G06: a worker that crashed after the LXP grant (no progress written yet) keeps the level bar on retry', async () => {
    const id = matchIds[0];
    const shown = await result(A, id);
    expect(shown.progress.level).not.toBeNull();
    await h.connection.collection('matches').updateOne(
      { _id: new Types.ObjectId(id) },
      {
        $set: {
          status: 'scoring',
          scoringAt: new Date(0),
          'participants.$[].settlement.state': 'settling',
          'participants.$[].settlement.claimedAt': new Date(0),
        },
        $unset: { 'participants.$[].settlement.result.progress': '' },
      },
    );
    await settle.settleMatch(id);
    const again = await result(A, id);
    // the bar before comes from the saved pre-grant snapshot, not the live
    // level (A played later matches, so `after` has moved on since)
    expect(again.progress.level.before).toEqual(shown.progress.level.before);
    expect(again.standings).toEqual(shown.standings);
  }, 120_000);

  it('M28 R2: a worker that crashed after the RXP write (step not marked yet) pays no RXP twice and shows the same rank result', async () => {
    const id = matchIds[0];
    const shown = await result(A, id);
    expect(shown.rxp).not.toBeNull();
    const matches = h.connection.collection('matches');
    const rankRows = h.connection.collection('player-rank-state');
    const mine = (m: any) =>
      m.participants.find((p: any) => String(p.userId) === A.mongoId);
    const saved = mine(
      (await matches.findOne({ _id: new Types.ObjectId(id) }))!,
    ).settlement.rankBefore;
    // the ladder before the match was saved; the rank row holds the match
    expect(saved.rankXp).toBe(shown.rxp.before.rank_xp);
    const row = async () =>
      (await rankRows.findOne({ userId: oid(A), seasonId: saved.seasonId }))!;
    const rowBefore = await row();
    expect(rowBefore.rankedMatchIds).toContain(id);

    // Crash between the rank write and the step mark: back to `scoring`,
    // participants `settling`, the RANK step and its result not saved.
    await matches.updateOne({ _id: new Types.ObjectId(id) }, {
      $set: {
        status: 'scoring',
        scoringAt: new Date(0),
        'participants.$[].settlement.state': 'settling',
        'participants.$[].settlement.claimedAt': new Date(0),
      },
      $pull: { 'participants.$[].settlement.steps': 'rank' },
      $unset: { 'participants.$[].settlement.result.rxp': '' },
    } as any);
    await settle.settleMatch(id);

    const rowAfter = await row();
    expect([rowAfter.rank, rowAfter.subTier, rowAfter.rankXp]).toEqual([
      rowBefore.rank,
      rowBefore.subTier,
      rowBefore.rankXp,
    ]);
    expect(rowAfter.rankedMatchIds).toEqual(rowBefore.rankedMatchIds);
    // the same block, built from the saved ladder (A has moved on since)
    expect((await result(A, id)).rxp).toEqual(shown.rxp);
    const after = (await matches.findOne({ _id: new Types.ObjectId(id) }))!;
    expect(after.status).toBe('settled');
    expect(mine(after).settlement.steps).toContain('rank');
  }, 120_000);

  it('M28 R2: the sweep skips a match waiting for its retry time or at the attempt cap', async () => {
    const repo = h.app.get(MatchRepository);
    const matches = h.connection.collection('matches');
    const now = new Date();
    const old = new Date('2001-01-01T00:00:00.000Z');
    const doc = (extra: Record<string, unknown>) => ({
      _id: new Types.ObjectId(),
      status: 'ended',
      endedAt: old,
      participants: [],
      rev: 0,
      ...extra,
    });
    const rows = {
      noCounter: doc({}),
      due: doc({
        settleAttempts: 3,
        settleRetryAt: new Date(now.getTime() - 1_000),
      }),
      waiting: doc({
        settleAttempts: 3,
        settleRetryAt: new Date(now.getTime() + 3_600_000),
      }),
      capped: doc({ settleAttempts: MAX_SETTLE_ATTEMPTS, settleRetryAt: null }),
      stuck: doc({ status: 'scoring', scoringAt: old, settleAttempts: 2 }),
      stuckCapped: doc({
        status: 'scoring',
        scoringAt: old,
        settleAttempts: MAX_SETTLE_ATTEMPTS,
      }),
    };
    await matches.insertMany(Object.values(rows));
    try {
      const found = new Set(
        (
          await repo.findUnsettled(
            new Date(now.getTime() - SETTLE_STALE_MS),
            now,
            MAX_SETTLE_ATTEMPTS,
            10_000,
          )
        ).map((r) => String(r._id)),
      );
      const picked = Object.fromEntries(
        Object.entries(rows).map(([k, r]) => [k, found.has(String(r._id))]),
      );
      expect(picked).toEqual({
        noCounter: true,
        due: true,
        waiting: false,
        capped: false,
        stuck: true,
        stuckCapped: false,
      });
    } finally {
      await matches.deleteMany({
        _id: { $in: Object.values(rows).map((r) => r._id) },
      });
    }
  });

  it('quit after the start: DP lines only, no Base pay, −30 RXP; the opponent wins with Base pay', async () => {
    const [C, D] = [await h.auth('g01-c'), await h.auth('g01-d')];
    at(2 * 3_600 * SEC);
    await openSession(C);
    await openSession(D);
    const id = await duel(
      2 * 3_600 * SEC,
      { s: C, drive: DD_5000 },
      { s: D, drive: DD_A },
      { bQuitAtTick: 600 },
    );
    const d = await result(D, id);
    expect(d).toMatchObject({
      status: 'settled',
      outcome: 'loss',
      exit: 'quit',
    });
    expect(d.exp.lines.map((l: any) => l.id)).toEqual([
      'DP-01',
      'DP-02',
      'DP-03',
    ]);
    expect(d.rc.base_pay).toBe(0);
    expect(d.rxp.total).toBe(-30);
    // A new Captain sits at the Salik floor (RA #11): the loss below it counts 0.
    expect(d.rxp.lines).toEqual([
      { id: 'QUIT', rxp: -30 },
      { id: 'FLOOR', rxp: 30 },
    ]);
    expect(d.rxp.after).toMatchObject({ rank: 'salik', rank_xp: 0 });
    const c = await result(C, id);
    expect(c).toMatchObject({ outcome: 'win' });
    expect(c.rc.base_pay).toBe(10);

    // BF53 · QA TC-165: the quit is a minimal 'Match Abandoned' row with the
    // RXP penalty (Stats & History #9), the winner's a normal win row.
    const quitRows = await request(h.server)
      .get('/profile/history?mode=duel&source=matchmaking')
      .set(auth(D));
    expect(quitRows.status).toBe(200);
    expect(quitRows.body.data.rows).toEqual([
      expect.objectContaining({
        match_id: id,
        result: 'abandoned',
        position: null,
        drift_pts: null,
        rxp: d.rxp.total,
        rc: null,
      }),
    ]);
    const winRows = await request(h.server)
      .get('/profile/history?mode=duel&source=matchmaking')
      .set(auth(C));
    expect(winRows.body.data.rows[0]).toMatchObject({
      match_id: id,
      result: 'win',
    });
  }, 300_000);

  it('disconnect (no return in 90 s): −20 RXP, DP lines only, the opponent wins', async () => {
    const [E, F] = [await h.auth('g01-e'), await h.auth('g01-f')];
    at(3 * 3_600 * SEC);
    await openSession(E);
    await openSession(F);
    // F drops at ~10 s: the 90 s run out (~101 s) before the 120 s end. A
    // drop in the last 90 s carries no penalty (BF33, next case).
    const id = await duel(
      3 * 3_600 * SEC,
      { s: E, drive: DD_5000 },
      { s: F, drive: DD_A },
      { bDropAtTick: 200 },
    );
    const f = await result(F, id);
    expect(f).toMatchObject({
      status: 'settled',
      outcome: 'loss',
      exit: 'disconnected',
    });
    expect(f.rxp.total).toBe(-20);
    expect(f.rc.base_pay).toBe(0);
    expect((await result(E, id)).outcome).toBe('win');
  }, 300_000);

  it('BF33 (Rank #4, Ashish §57 #3): the leader drops at 60 s and the race ends inside the 90 s: no penalty, keeps the win, completed, Base pay', async () => {
    const [E, F] = [await h.auth('g01-e3'), await h.auth('g01-f3')];
    at(3.25 * 3_600 * SEC);
    await openSession(E);
    await openSession(F);
    // F (5,000 DP in the first 50 s) leads E (~4,000) and drops at 60 s; the
    // 120 s race ends ~59 s later, before F's 90 s run out. The deadline
    // (end + 60 s) still marks F disconnected; settlement forgives it.
    const id = await duel(
      3.25 * 3_600 * SEC,
      { s: E, drive: DD_B },
      { s: F, drive: DD_5000 },
      { bDropAtTick: 1200 },
    );
    const f = await result(F, id);
    expect(f).toMatchObject({
      status: 'settled',
      outcome: 'win',
      position: 1,
      exit: 'finished',
    });
    expect(f.stats.drift_points).toBeGreaterThan(
      (await result(E, id)).stats.drift_points,
    );
    expect(f.rc.base_pay).toBe(10);
    expect(f.rxp.total).toBeGreaterThan(0);
    const e = await result(E, id);
    expect(e).toMatchObject({ status: 'settled', outcome: 'loss' });
    expect(e.rc.base_pay).toBe(10);
    // The stored exit stays the raw fact (disconnected at the deadline).
    const m = await h.connection
      .collection('matches')
      .findOne({ _id: new Types.ObjectId(id) });
    const pf = (m!.participants as any[]).find(
      (p) => String(p.userId) === F.mongoId,
    );
    expect(pf.exit).toBe('disconnected');
    expect(pf.settlement.rewardExit).toBe('completed');
  }, 300_000);

  it('BF22: the rival drops at 10 s and is not back in 90 s; finishing early at 105 s is a win with Base pay, not a quit', async () => {
    const [E, F] = [await h.auth('g01-e2'), await h.auth('g01-f2')];
    at(3.5 * 3_600 * SEC);
    await openSession(E);
    await openSession(F);
    const id = await duel(
      3.5 * 3_600 * SEC,
      { s: E, drive: DD_5000 },
      { s: F, drive: DD_A },
      { bDropAtTick: 200, aFinishAtS: 105 },
    );
    const e = await result(E, id);
    expect(e).toMatchObject({
      status: 'settled',
      outcome: 'win',
      exit: 'finished',
    });
    expect(e.rc.base_pay).toBe(10);
    expect(e.rxp.total).toBeGreaterThan(0);
    const f = await result(F, id);
    expect(f).toMatchObject({
      status: 'settled',
      outcome: 'loss',
      exit: 'disconnected',
    });
    expect(f.rxp.total).toBe(-20);
    expect(f.rc.base_pay).toBe(0);
  }, 300_000);

  it('voided (320 km/h) → no rows + validation_issue, the opponent wins vs 0; held (HUD off) → no rows until release', async () => {
    const [G, Hh] = [await h.auth('g01-g'), await h.auth('g01-h')];
    at(4 * 3_600 * SEC);
    await openSession(G);
    await openSession(Hh);
    const fast = recipe([{ s: 20, kmh: 320, deg: 20 }], TICKS.duel);
    const id = await duel(
      4 * 3_600 * SEC,
      { s: G, drive: DD_B },
      { s: Hh, drive: fast },
    );
    const voided = await result(Hh, id);
    expect(voided).toMatchObject({
      status: 'voided',
      notice: 'validation_issue',
    });
    expect(await ledger(Hh, id)).toHaveLength(0);
    expect((await result(G, id)).outcome).toBe('win');

    const id2 = await duel(
      4 * 3_600 * SEC + 10 * 60 * SEC,
      { s: G, drive: DD_B },
      { s: Hh, drive: DD_A },
      { bHud: true },
    );
    const held = await result(Hh, id2);
    expect(held).toMatchObject({ status: 'held', notice: 'under_review' });
    expect(held.rc.granted).toBe(0);
    expect(await ledger(Hh, id2)).toHaveLength(0);
  }, 300_000);

  it('bot fill: a leased bot account (normal-looking, human rank), server trace score, no bot progression', async () => {
    // BF8 (Game Modes #40): the bot drives the rank band of the bot_skill
    // config its match pinned; here a fast band (158 km/h × 85°), so the
    // trace, the HUD and the settle all show far more than the defaults give
    const config = h.app.get(RemoteConfigService);
    const resolve = config.resolve.bind(config);
    const fast = {
      kmh: [158, 158] as [number, number],
      deg: [85, 85] as [number, number],
      drift_s: [120, 120] as [number, number],
      gap_s: [1, 1] as [number, number],
    };
    const skillSpy = jest
      .spyOn(config, 'resolve')
      .mockImplementation(async (snap: string, key: any) =>
        key === 'bot_skill'
          ? (Object.fromEntries(RANK_NAMES.map((r) => [r, fast])) as never)
          : resolve(snap, key),
      );
    const P = await h.auth('g01-p');
    at(5 * 3_600 * SEC);
    await openSession(P);
    const botFusion = `fs-g01-bot-${Date.now()}`;
    await queued('drift_duel', botFusion, [P], 1);
    const t = await ticket(P, {
      mode: 'drift_duel',
      room_kind: 'auto',
      fusion_session: botFusion,
    });
    at(5 * 3_600 * SEC + 31 * SEC);
    const live = await post(P, t, 'start', { ai_fill: 1 });
    expect(live.body.data.status).toBe('live');
    const bot = live.body.data.roster.find((r: any) => r.ai);
    expect(bot.player_id).toMatch(/^\d{10}$/);
    expect(bot.display_name).toMatch(/^Player#\d{7}$/);
    expect(bot.rank.rank).toBe(
      live.body.data.roster.find((r: any) => !r.ai).rank.rank,
    );
    // BF8 (Number Plate #30): a shop-style plate picked at the lease
    expect(bot.plate.code).toMatch(/^[A-Z]$/);
    expect(bot.plate.number).toMatch(/^[1-9]\d{4}$/);
    expect(['UAE', 'KSA', 'KWT', 'QAT', 'BHR', 'OMN']).toContain(
      bot.plate.country,
    );

    const trace = await request(h.server)
      .get(`/matches/${t.claims.match_id}/bot-trace`)
      .set(auth(P))
      .set('x-match-ticket', t.ticket);
    expect(trace.status).toBe(200);
    expect(trace.body.data[0].points_per_s).toHaveLength(120);
    expect(trace.body.data[0].points_per_s[119]).toBeGreaterThan(10_000);

    at(5 * 3_600 * SEC + 152 * SEC);
    const sp = drive(DD_A);
    await stream(P, t, sp);
    await finish(P, t, sp);
    await settleNow(t.claims.match_id);
    const r = await result(P, t.claims.match_id);
    // the leased bot's row carries its own account's identity like any Captain's
    expectCardIdentity(r);
    expect(r.standings.find((s: any) => s.slot === bot.slot)).toHaveProperty(
      'photo_id',
    );
    const botPoints = trace.body.data[0].points_per_s[119];
    expect(r.standings.find((s: any) => s.slot === bot.slot).drift_points).toBe(
      botPoints,
    );
    expect(r.outcome).toBe(8_000 > botPoints ? 'win' : 'loss');
    expect(r.standings.find((s: any) => s.slot === bot.slot).position).toBe(
      r.outcome === 'win' ? 2 : 1,
    );
    // the bot that played (the pool reuses a free bot before creating one), released after the settle
    const botUser = await h.connection
      .collection('users')
      .findOne({ playerId: bot.player_id });
    const botAccount = await h.connection
      .collection('bot_accounts')
      .findOne({ userId: botUser!._id, leasedMatchId: null });
    expect(botAccount).toBeTruthy();
    expect(
      await h.connection
        .collection('wallet_transactions')
        .countDocuments({ userId: botAccount!.userId }),
    ).toBe(0);
    // BF37 (Game Modes #39: no Add friend / Mini-Card on a bot; Friend System
    // #19): the settle never makes the bot a Recent Player, on either list
    expect(
      await h.connection.collection('recent-players').countDocuments({
        $or: [
          { userId: oid(P), recentPlayerId: botUser!._id },
          { userId: botUser!._id, recentPlayerId: oid(P) },
        ],
      }),
    ).toBe(0);
    const recent = await request(h.server).get('/friends/recent').set(auth(P));
    expect(recent.status).toBe(200);
    expect(
      recent.body.data.map(
        (x: { player: { player_id: string } }) => x.player.player_id,
      ),
    ).not.toContain(bot.player_id);
    expect(skillSpy).toHaveBeenCalledWith(expect.any(String), 'bot_skill');
    skillSpy.mockRestore();
  }, 300_000);

  it('Elimination examples with server cuts: A 1st 83 EXP → 26 RC, B 3rd 16 EXP → 13 RC, C 5th 5 EXP → 11 RC', async () => {
    const [EA, EB, EC, EX, EY] = await Promise.all(
      ['ea', 'eb', 'ec', 'ex', 'ey'].map((l) => h.auth(`g01-${l}`)),
    );
    const base = 6 * 3_600 * SEC;
    at(base);
    for (const s of [EA, EB, EC, EX, EY]) await openSession(s);
    // History the examples assume: A won the previous Elimination of this
    // session (streak 2 now); B already played one today (no EB-01).
    const dayKey = h.app
      .get(ClockService)
      .dayKey(new Date(T0.getTime() + base));
    const prior = (s: GuestSession, settlement: Record<string, unknown>) => ({
      _id: new Types.ObjectId(),
      mode: 'elimination',
      status: 'settled',
      dayKey,
      endedAt: new Date(T0.getTime() + base - 60 * SEC),
      participants: [
        {
          userId: oid(s),
          playSessionId: sessions.get(s.mongoId),
          settlement: { state: 'settled', ...settlement },
        },
      ],
    });
    const fixtures = [
      prior(EA, { streakAfter: 1, firstOfDay: false }),
      prior(EB, { streakAfter: 0, firstOfDay: true }),
    ];
    await h.connection.collection('matches').insertMany(fixtures);
    matchIds.push(...fixtures.map((f) => String(f._id)));

    const fusion = `fs-g01-elim-${Date.now()}`;
    const players = [EA, EB, EC, EX, EY];
    await queued('elimination', fusion, players);
    const tickets: Ticket[] = [];
    for (const s of players)
      tickets.push(
        await ticket(s, {
          mode: 'elimination',
          room_kind: 'auto',
          fusion_session: fusion,
        }),
      );
    expect(
      (await post(EA, tickets[0], 'start', { ai_fill: 0 })).body.data.status,
    ).toBe('live');
    const id = tickets[0].claims.match_id as string;

    const d = (s: number, kmh: number) => ({ s, kmh, deg: 85 });
    const drives = [
      // A: 4 × 45 s @ 173 km/h (100 pts/s), one per window = 18,000.
      elimRecipe([[d(45, 173)], [d(45, 173)], [d(45, 173)], [d(45, 173)]]),
      // B: 6 × 18 s + 1 × 12 s @ 115 km/h (75 pts/s) = 9,000; lowest at 4:00.
      elimRecipe([
        [d(18, 115), d(18, 115), d(18, 115)],
        [d(18, 115), d(18, 115)],
        [d(18, 115), d(12, 115)],
      ]),
      // C: 4 × 8 s @ 65 km/h (75 pts/s) + 8 s @ 50 km/h (50 pts/s) = 2,800; lowest at 2:00.
      elimRecipe([[d(8, 65), d(8, 65), d(8, 65), d(8, 65), d(8, 50)]]),
      // X: 30 s @ 158 per window (3,000 each); 2nd.
      elimRecipe([[d(30, 158)], [d(30, 158)], [d(30, 158)], [d(30, 158)]]),
      // Y: 3,000 then 1,000; cut at 3:00 (4th).
      elimRecipe([[d(30, 158)], [d(10, 158)]]),
    ].map((r, i) => drive(r, { x: i * 5_000_000 }));

    // Live cut at 2:00 once window 1 is in.
    at(base + 121 * SEC);
    for (const [i, s] of players.entries())
      await stream(s, tickets[i], drives[i], { upToTick: 2_400 });
    const cut1 = await post(EC, tickets[2], 'cuts/1');
    expect(cut1.status).toBe(200);
    expect(cut1.body.data).toMatchObject({
      window: 1,
      cut: [tickets[2].claims.slot],
      position: 5,
      match_over: false,
    });

    at(base + 301 * SEC);
    for (const [i, s] of players.entries()) {
      await stream(s, tickets[i], drives[i], { from: 2_400 });
    }
    for (const [i, s] of players.entries()) {
      // Every eliminated Captain Exits; Exit after elimination still completes.
      await finish(s, tickets[i], drives[i]);
    }
    await settleNow(id);

    const [a, b, c] = [
      await result(EA, id),
      await result(EB, id),
      await result(EC, id),
    ];
    expect(a).toMatchObject({ outcome: 'win', position: 1 });
    expect(a.exp).toMatchObject({
      base: 83,
      position_multiplier_pct: 100,
      final: 83,
    });
    expect(a.rc).toMatchObject({ from_exp: 16, base_pay: 10, base: 26 });
    expect(b).toMatchObject({ position: 3 });
    expect(b.stats.drift_points).toBe(9_000);
    expect(b.exp).toMatchObject({
      base: 30,
      position_multiplier_pct: 55,
      final: 16,
    });
    expect(b.rc).toMatchObject({ from_exp: 3, base_pay: 10, base: 13 });
    expect(c).toMatchObject({ position: 5 });
    expect(c.exp).toMatchObject({
      base: 19,
      position_multiplier_pct: 30,
      final: 5,
    });
    expect(c.rc).toMatchObject({ from_exp: 1, base_pay: 10, base: 11 });
    expect((await result(EX, id)).position).toBe(2);
    expect((await result(EY, id)).position).toBe(4);
    expect(c.rc.granted).toBe(rcPaid(c.rc));
  }, 600_000);

  it('Training: 200 pts = 1 LXP, 150 LXP per Riyadh day, no RC/RXP; GET /training/today', async () => {
    const T = await h.auth('g01-t');
    const base = 8 * 3_600 * SEC;
    at(base);
    await openSession(T);
    const session = async (offset: number, drifts: DriveSegment[]) => {
      at(base + offset);
      const t = await ticket(T, { mode: 'training', room_kind: 'solo' });
      const s = drive(drifts);
      at(base + offset + (s.px.length / 20) * SEC + SEC);
      await stream(T, t, s);
      await finish(T, t, s);
      await settleNow(t.claims.match_id);
      return result(T, t.claims.match_id);
    };
    // 6,000 pts: 48 s at 200 km/h × 85° (125 pts/s).
    const r1 = await session(
      0,
      recipe([{ s: 48, kmh: 200, deg: 85 }], 48 * 20),
    );
    expect(r1.lxp).toMatchObject({
      base: 30,
      granted: 30,
      cap: 150,
      today: 30,
    });
    expect(r1.rc.granted).toBe(0);
    expect(r1.rxp).toBeNull();
    // 60,000 pts → 300 gross → capped at 150 for the day (120 more).
    const r2 = await session(
      10 * 60 * SEC,
      recipe([{ s: 480, kmh: 200, deg: 85 }], 480 * 20),
    );
    expect(r2.lxp).toMatchObject({ base: 120, granted: 120, today: 150 });
    // After the cap: 12,000 pts → 0.
    const r3 = await session(
      30 * 60 * SEC,
      recipe([{ s: 96, kmh: 200, deg: 85 }], 96 * 20),
    );
    expect(r3.lxp.granted).toBe(0);
    const today = await request(h.server).get('/training/today').set(auth(T));
    expect(today.body.data).toMatchObject({
      lxp_today: 150,
      cap: 150,
      capped: true,
      all_time_best: 60_000,
    });
  }, 600_000);
});
