/**
 * M24 · LXP Boost weekend + event missions through the real G01 match settle
 * (full app, guest accounts, real HTTP: play session → queue → ticket →
 * start → signed telemetry → finish → server settlement → ledger) on the
 * development Mongo + Redis. The clock is virtual; the `live_events` key is
 * NOT written to the shared dev DB (the service's config read is stubbed).
 * - in a boost weekend match LXP is ×2; RC, RXP and BPXP are unchanged;
 * - after the weekend match LXP is ×1 again;
 * - the same settle moves the live event missions (`progress.event_missions`).
 * The G01 drive helpers are copied from `g01-match-settle.e2e-spec.ts`
 * (PC-1's file, not edited). Guests, matches and their rows are removed.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m24-boost-settle --testPathIgnorePatterns=prod-live-api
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
import { MatchDeadlineScheduler } from '../src/modules/match/match-deadline.scheduler';
import { MatchRosterService } from '../src/modules/match/match-roster.service';
import { ThrottlerBehindProxyGuard } from '../src/common/guards/throttler-behind-proxy.guard';
import {
  batches,
  drive,
  type DriveSegment,
} from './utils/telemetry-fixture.builder';
import { ClockService } from '../src/modules/clock/clock.service';
import { ScoringService } from '../src/modules/scoring/scoring.service';
import { MatchSettleService } from '../src/modules/match-settle/match-settle.service';
import { LiveEventsService } from '../src/modules/live-events/live-events.service';
import {
  fixtureConfig,
  fixtureEvent,
} from '../src/modules/live-events/live-events.fixtures';
import type { Samples } from '../src/modules/scoring/scoring.types';

const SEC = 1000;
const TICKS = { duel: 2_400 };
/** 2027-01-12 12:00 Asia/Riyadh: inside the fixture boost weekend (ends 13 Jan 24:00). */
const T0 = new Date('2027-01-12T09:00:00.000Z');
/** Two days later: the weekend is over, the event missions still run. */
const AFTER_BOOST = 2 * 24 * 3_600 * SEC;

const CONFIG = fixtureConfig([
  fixtureEvent({
    id: 'm24s_boost',
    template: 'lxp_boost',
    starts_at: '2027-01-11T21:00:00.000Z',
    ends_at: '2027-01-13T21:00:00.000Z',
  }),
  fixtureEvent({
    id: 'm24s_missions',
    template: 'event_missions',
    starts_at: '2027-01-11T21:00:00.000Z',
    ends_at: '2027-01-18T21:00:00.000Z',
  }),
]);

type Ticket = {
  ticket: string;
  telemetry_key: string;
  claims: Record<string, any>;
};

type Drift = { s: number; kmh: number; deg: number };

/** Plausible drive (copied from G01): ramps ≤ 2 km/h per tick, 5° straights between drifts. */
class Track {
  readonly segs: DriveSegment[] = [];
  ticks = 0;
  private kmh: number | null = null;

  private push(seg: DriveSegment) {
    this.segs.push(seg);
    this.ticks += seg.ticks;
  }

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

  padTo(tick: number): this {
    if (this.kmh === null) this.kmh = 60;
    if (tick > this.ticks)
      this.push({ ticks: tick - this.ticks, kmh: this.kmh, deg: 5 });
    return this;
  }
}

function recipe(drifts: Drift[], total: number): DriveSegment[] {
  const t = new Track();
  drifts.forEach((d) => t.drift(d));
  return t.padTo(total).segs;
}

describe('M24 boost weekend through the match settle (e2e)', () => {
  let h: E2eHarness;
  let settle: MatchSettleService;
  const scoring = new ScoringService();
  const clock = { value: T0 };
  const matchIds: string[] = [];
  const startedAt = new Date();
  let fusionSeq = 0;
  let reqSeq = 0;

  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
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

  async function stream(s: GuestSession, t: Ticket, samples: Samples) {
    for (const batch of batches(t as never, samples)) {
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

  const finish = (s: GuestSession, t: Ticket, samples: Samples) =>
    post(s, t, 'finish', {
      exit: 'finished',
      last_seq: -1,
      client_summary: {
        drift_points: pointsOf(samples),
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

  /** A beats B in a queued Drift Duel from `offsetMs`; returns the match id. */
  async function duel(
    offsetMs: number,
    a: { s: GuestSession; drive: DriveSegment[] },
    b: { s: GuestSession; drive: DriveSegment[] },
  ): Promise<string> {
    at(offsetMs);
    // the clock jumps days between duels: each duel opens fresh play sessions
    await openSession(a.s);
    await openSession(b.s);
    const fusion = `fs-m24-${Date.now().toString(36)}-${++fusionSeq}`;
    const anchor = await h.app.get(MatchRosterService).human(a.s.mongoId, 0);
    await h.app.get(MatchService).createQueued({
      mode: 'drift_duel',
      fusionSession: fusion,
      reserved: [a.s.mongoId, b.s.mongoId],
      aiFill: 0,
      botRank: anchor.rank,
    });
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
    at(offsetMs + 121 * SEC);
    await stream(a.s, ta, sa);
    await stream(b.s, tb, sb);
    expect((await finish(a.s, ta, sa)).status).toBe(202);
    expect((await finish(b.s, tb, sb)).status).toBe(202);
    const id = ta.claims.match_id as string;
    await settleNow(id);
    return id;
  }

  const WIN = recipe(
    [
      { s: 38, kmh: 158, deg: 85 },
      { s: 21, kmh: 158, deg: 85 },
    ],
    TICKS.duel,
  );
  const LOSE = recipe([{ s: 20, kmh: 94, deg: 85 }], TICKS.duel);

  let A: GuestSession;
  let B: GuestSession;

  beforeAll(async () => {
    jest
      .spyOn(ThrottlerBehindProxyGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    h = await createE2eHarness();
    jest
      .spyOn(h.app.get(ClockService), 'now')
      .mockImplementation(() => clock.value);
    jest.spyOn(h.redis, 'checkRateLimit').mockResolvedValue(true);
    // The dev Redis is shared: another server's match-deadline worker would run
    // these virtual-time (past) deadlines on the real clock and cancel or end
    // the matches mid-test. Deadlines here are driven by hand (processDeadline).
    jest
      .spyOn(h.app.get(MatchDeadlineScheduler), 'schedule')
      .mockResolvedValue(undefined);
    jest
      .spyOn(h.app.get(LiveEventsService), 'events')
      .mockResolvedValue(CONFIG);
    settle = h.app.get(MatchSettleService);
    A = await h.auth('pc2_m24-boost-a');
    B = await h.auth('pc2_m24-boost-b');
    at(0);
    await openSession(A);
    await openSession(B);
  }, 180_000);

  afterAll(async () => {
    jest.restoreAllMocks();
    if (!h) return;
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
        .collection('crew-season-scores')
        .deleteMany({ userId: { $in: users } }),
      h.connection
        .collection('bot_accounts')
        .deleteMany({ _id: { $in: bots.map((b) => b._id) } }),
    ]).catch(() => undefined);
    await closeHarness(h);
  }, 180_000);

  it('boost weekend: match LXP ×2; RC, RXP and BPXP unchanged; event missions move', async () => {
    const id = await duel(0, { s: A, drive: WIN }, { s: B, drive: LOSE });
    const r = await result(A, id);

    expect(r.lxp.multiplier).toBe(2);
    expect(r.lxp.base).toBe(r.exp.final);
    expect(r.lxp.granted).toBe(r.exp.final * 2);

    const rows = await ledger(A, id);
    const lxp = rows.filter((x) => x.currency === 'LXP');
    expect(lxp).toHaveLength(1);
    expect(lxp[0]).toMatchObject({
      base: r.exp.final,
      amount: r.exp.final * 2,
    });
    // RC: floor(EXP/5) + Base pay, × Prosperity only (never the boost)
    const rc = rows.filter((x) => x.currency === 'RC');
    expect(rc).toHaveLength(1);
    expect(r.rc.base).toBe(r.rc.from_exp + r.rc.base_pay);
    expect(rc[0].amount).toBe(
      Math.floor(r.rc.base * (r.rc.prosperity_index ?? 1) + 1e-9),
    );
    // RXP: the rank engine's lines only (no boost line), total = their sum
    if (r.rxp) {
      const lines = r.rxp.lines as { id: string; rxp: number }[];
      expect(lines.some((l) => /boost|lxp/i.test(l.id))).toBe(false);
      expect(lines.reduce((s, l) => s + l.rxp, 0)).toBe(r.rxp.total);
    }
    // BPXP: only from completed missions (none here), never boosted
    expect(rows.filter((x) => x.currency === 'BPXP')).toHaveLength(0);

    expect(r.progress.event_missions).toEqual([
      expect.objectContaining({
        event_id: 'm24s_missions',
        mission_id: 'win_two',
        before: 0,
        after: 1,
        completed: false,
      }),
    ]);
    const lost = await result(B, id);
    expect(lost.lxp.multiplier).toBe(2);
    expect(lost.progress.event_missions ?? []).toEqual([]);
  }, 600_000);

  it('after the weekend: match LXP ×1; the 2nd win completes the event mission', async () => {
    const id = await duel(
      AFTER_BOOST,
      { s: A, drive: WIN },
      { s: B, drive: LOSE },
    );
    const r = await result(A, id);
    expect(r.lxp.multiplier).toBe(1);
    expect(r.lxp.granted).toBe(r.exp.final);
    const [m] = r.progress.event_missions;
    expect(m).toMatchObject({ after: 2, completed: true });
    // BPXP goes on the active pass (null only when no pass is active)
    if (m.bpxp !== null) {
      expect(m.bpxp).toBe(100);
      expect(r.progress.bpxp).toBeGreaterThanOrEqual(100);
    }
  }, 600_000);
});
