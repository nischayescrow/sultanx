/**
 * MF9 Drift Club rooms (GDD 2026-10-31) against the development Mongo +
 * Redis (full app, guest accounts, real HTTP). The clock is virtual.
 * - Room Timer #59–65: the room ends `lobby.club.room_min` after creation;
 *   last 5 min no new Captain / reconnect (409 CLUB_ROOM_ENDING); last 3 min
 *   no challenge invite; 0:00 closes every record (PST-12b `room_ended`).
 * - Challenge invite #15–17 / #32: only Captains who ACCEPT the 10 s invite
 *   are ranked; RC only with ≥ 2 accepted humans; Exit Car during it = out;
 *   passengers get no invite.
 * Guests, matches, telemetry, club slots, ledger rows and counters made here
 * are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=mf9-club-rooms --testPathIgnorePatterns=prod-live-api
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
import { ThrottlerBehindProxyGuard } from '../src/common/guards/throttler-behind-proxy.guard';
import { ClockService } from '../src/modules/clock/clock.service';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { MatchSettleService } from '../src/modules/match-settle/match-settle.service';
import { MatchService } from '../src/modules/match/match.service';
import { MatchDeadlineScheduler } from '../src/modules/match/match-deadline.scheduler';
import { ScoringService } from '../src/modules/scoring/scoring.service';
import { MatchTelemetryRepository } from '../src/modules/telemetry/repositories/match-telemetry.repository';
import type { Samples } from '../src/modules/scoring/scoring.types';
import {
  batches,
  drive,
  type DriveSegment,
} from './utils/telemetry-fixture.builder';

const SEC = 1000;
/** 2026-11-04 10:00 Asia/Riyadh (one Riyadh day for the whole spec). */
const T0 = new Date('2026-11-04T07:00:00.000Z');

type Ticket = {
  ticket: string;
  telemetry_key: string;
  claims: Record<string, any>;
};

/**
 * A plausible drive: straight at 60 km/h (5°), and at each `drifts[i].at`
 * tick a drift of `s` seconds at 158 km/h × 85° (100 pts/s), with ramps of
 * 2 km/h a tick (under the anti-cheat acceleration limits).
 */
function track(
  drifts: { at: number; s: number }[],
  total: number,
): DriveSegment[] {
  const segs: DriveSegment[] = [];
  let ticks = 0;
  let kmh = 60;
  const push = (n: number, speed: number, deg: number) => {
    if (n <= 0) return;
    segs.push({ ticks: n, kmh: speed, deg });
    ticks += n;
  };
  const ramp = (to: number) => {
    const n = Math.ceil(Math.abs(to - kmh) / 2);
    for (let i = 1; i <= n; i++) {
      push(1, Math.round((kmh + ((to - kmh) * i) / n) * 10) / 10, 5);
    }
    kmh = to;
  };
  for (const d of drifts) {
    const rampTicks = Math.ceil(Math.abs(158 - kmh) / 2);
    push(d.at - rampTicks - ticks, kmh, 5);
    ramp(158);
    push(Math.round(d.s * 20), 158, 85);
    ramp(60);
  }
  push(total - ticks, kmh, 5);
  return segs;
}

describe('MF9 Drift Club rooms (e2e)', () => {
  let h: E2eHarness;
  const scoring = new ScoringService();
  const clock = { value: T0 };
  const matchIds: string[] = [];
  const rooms: string[] = [];
  let reqSeq = 0;
  let fusionSeq = 0;
  let realGet: RemoteConfigService['get'];
  let roomMin: number | null = null;

  const at = (ms: number) => {
    clock.value = new Date(T0.getTime() + ms);
  };
  const auth = (s: GuestSession) => ({
    Authorization: `Bearer ${s.accessToken}`,
  });
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const sessions = new Map<string, string>();

  async function openSession(s: GuestSession) {
    const res = await request(h.server)
      .post('/play-sessions')
      .set(auth(s))
      .send({ reason: 'cold_start' });
    expect(res.status).toBeLessThan(300);
    sessions.set(s.mongoId, res.body.data.play_session_id);
  }

  const newRoom = () => {
    const room = `fs-mf9-${Date.now().toString(36)}-${++fusionSeq}`;
    rooms.push(room);
    return room;
  };

  const ticketBody = (s: GuestSession, room: string) => ({
    request_id: `7f1c2c5e-3c1a-4b7e-9a4f-${(Date.now() * 100 + ++reqSeq).toString(16).slice(-12).padStart(12, '0')}`,
    play_session_id: sessions.get(s.mongoId),
    client_build: 120,
    mode: 'drift_club',
    room_kind: 'auto',
    fusion_session: room,
  });

  async function ticket(s: GuestSession, room: string): Promise<Ticket> {
    const res = await request(h.server)
      .post('/matches/tickets')
      .set(auth(s))
      .send(ticketBody(s, room));
    if (res.status !== 200) {
      throw new Error(`ticket ${res.status} ${JSON.stringify(res.body)}`);
    }
    if (!matchIds.includes(res.body.data.claims.match_id)) {
      matchIds.push(res.body.data.claims.match_id);
    }
    return res.body.data;
  }

  const call = (
    method: 'get' | 'post',
    s: GuestSession,
    t: Ticket,
    path: string,
    body: object = {},
  ) => {
    const r = request(h.server)
      [method](`/matches/${t.claims.match_id}/${path}`)
      .set(auth(s))
      .set('x-match-ticket', t.ticket);
    return method === 'post' ? r.send(body) : r;
  };

  /**
   * MF9 (Drift Club #15): ACCEPT on slot k's 10 s invite for each Captain
   * (5 s before the challenge starts); the clock goes back where it was.
   */
  async function accept(k: number, ...who: [GuestSession, Ticket][]) {
    const saved = clock.value;
    const v = (await call('get', who[0][0], who[0][1], 'club')).body.data;
    const startsAt =
      v.epoch + (v.roam_s + k * (v.roam_s + v.challenge_s)) * SEC;
    clock.value = new Date(startsAt - 5 * SEC);
    for (const [s, t] of who) {
      const r = await call('post', s, t, `club/slots/${k}/accept`);
      expect(r.status).toBe(200);
    }
    clock.value = saved;
  }

  async function stream(
    s: GuestSession,
    t: Ticket,
    samples: Samples,
    opts: { badHud?: boolean; tickStart?: number } = {},
  ) {
    const chain = batches(t as never, samples, {
      tickStart: opts.tickStart ?? 0,
      // a HUD total far from the canonical score: anti-cheat holds (G01)
      extra: opts.badHud
        ? (i) => ({ hud: { points_total: 1_000_000 * (i + 1) } })
        : undefined,
    });
    for (const batch of chain) {
      const res = await request(h.server)
        .post(`/matches/${t.claims.match_id}/telemetry`)
        .set(auth(s))
        .set('x-match-ticket', t.ticket)
        .set('content-type', 'application/json')
        .send(JSON.stringify(batch));
      expect(res.status).toBe(200);
    }
  }

  /** Leaves the room; the client summary matches what was streamed (no divergence flag). */
  const leave = (s: GuestSession, t: Ticket, samples: Samples | null = null) =>
    call('post', s, t, 'finish', {
      exit: 'finished',
      last_seq: -1,
      client_summary: {
        drift_points: samples
          ? scoring.scoreBatches([
              { tick_start: 0, tick_count: samples.px.length, samples },
            ]).stats.drift_points
          : 0,
        longest_drift_ms: 0,
        peak_drift_speed_dkmh: 0,
        best_single_drift: 0,
      },
    });

  async function settled(s: GuestSession, matchId: string) {
    for (let i = 0; i < 60; i++) {
      const res = await request(h.server)
        .get(`/matches/${matchId}/result`)
        .set(auth(s));
      expect(res.status).toBe(200);
      if (res.body.data.status !== 'pending') return res.body.data;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`no result for ${matchId}`);
  }

  const counter = async (s: GuestSession) =>
    (
      await h.connection
        .collection('daily_counters')
        .findOne({ key: 'club_rc', userId: oid(s) })
    )?.count ?? 0;

  const clubLedger = (s: GuestSession) =>
    h.connection
      .collection('wallet_transactions')
      .find({ userId: oid(s), source: 'club_challenge' })
      .toArray();

  let A: GuestSession;
  let B: GuestSession;
  let C: GuestSession;

  beforeAll(async () => {
    jest
      .spyOn(ThrottlerBehindProxyGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    h = await createE2eHarness();
    jest
      .spyOn(h.app.get(ClockService), 'now')
      .mockImplementation(() => clock.value);
    // Telemetry expires 30 days after the (virtual) match and T0 is older than
    // that: without this the database deletes the batches mid-test (409
    // SEQ_GAP). afterAll removes them. Same as g01 / g04.
    const telemetry = h.app.get(MatchTelemetryRepository);
    const insert = telemetry.insert.bind(telemetry);
    jest
      .spyOn(telemetry, 'insert')
      .mockImplementation((row) => insert({ ...row, expireAt: null }));
    jest.spyOn(h.redis, 'checkRateLimit').mockResolvedValue(true);
    // The dev Redis is shared: another server's match-deadline worker would run
    // these virtual-time (past) deadlines on the real clock and cancel or end
    // the matches mid-test. Deadlines here are driven by hand (processDeadline).
    jest
      .spyOn(h.app.get(MatchDeadlineScheduler), 'schedule')
      .mockResolvedValue(undefined);
    const cfg = h.app.get(RemoteConfigService);
    realGet = cfg.get.bind(cfg);
    jest.spyOn(cfg, 'get').mockImplementation((async (key: string) => {
      const value = await realGet(key as never);
      if (key !== 'lobby' || roomMin === null) return value;
      const lobby = value as { club: object };
      return { ...lobby, club: { ...lobby.club, room_min: roomMin } };
    }) as never);
    // Matches pin `lobby` from the config snapshot: the room length override goes there too.
    const realResolve = cfg.resolve.bind(cfg);
    jest.spyOn(cfg, 'resolve').mockImplementation((async (
      id: string,
      key: string,
    ) => {
      const value = await realResolve(id, key as never);
      if (key !== 'lobby' || roomMin === null) return value;
      const lobby = value as { club: object };
      return { ...lobby, club: { ...lobby.club, room_min: roomMin } };
    }) as never);
    A = await h.auth('mf9-a');
    B = await h.auth('mf9-b');
    C = await h.auth('mf9-c');
    at(0);
    for (const s of [A, B, C]) await openSession(s);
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
        .collection('club_slots')
        .deleteMany({ room: { $in: rooms } }),
      h.connection
        .collection('wallet_transactions')
        .deleteMany({ userId: { $in: users } }),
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
        .collection('achievement-progress')
        .deleteMany({ userId: { $in: users } }),
      h.connection
        .collection('reward_grants')
        .deleteMany({ userId: { $in: users } }),
    ]).catch(() => undefined);
    await closeHarness(h);
  }, 180_000);

  const car = (
    s: GuestSession,
    t: Ticket,
    action: string,
    c: string,
    passenger = false,
  ) =>
    call('post', s, t, 'club/car', {
      action,
      car: c,
      ...(passenger ? { passenger } : {}),
    });

  it('room timer: ends room_min after creation; last 5 min no new Captain / reconnect; last 3 min no invite; 0:00 closes, PST-12b room_ended (#59–65)', async () => {
    roomMin = 10;
    const room = newRoom();
    const base = 0;
    at(base);
    for (const s of [A, B, C]) await openSession(s);
    const ta = await ticket(A, room);
    const v = (await call('get', A, ta, 'club')).body.data;
    expect(v).toMatchObject({
      room_ends_at: v.epoch + 600 * SEC,
      room_s: 600,
      last_join_s: 300,
      last_challenge_s: 180,
      invite_s: 10,
      // stamped right before the answer (virtual clock: the same instant)
      server_time: T0.getTime() + base,
    });
    expect(v.slots[0]).toMatchObject({
      slot: 0,
      invite_at: v.slots[0].starts_at - 10 * SEC,
      invitable: true,
      accepted: false,
      accepted_count: 0,
    });
    // The match record ends with the room (#63).
    const rec = await h.connection
      .collection('matches')
      .findOne({ _id: new Types.ObjectId(ta.claims.match_id) });
    expect(rec?.deadlineAt?.getTime()).toBe(v.epoch + 600 * SEC);

    // Before the invite window: refused.
    at(base + 60 * SEC);
    const early = await call('post', A, ta, 'club/slots/0/accept');
    expect(early.body).toMatchObject({
      statusCode: 409,
      code: 'CLUB_INVITE_CLOSED',
    });

    // 4:00: B joins; leaves 4:30; reconnects at 4:50 (5:10 left, > 5 min, #65).
    at(base + 240 * SEC);
    let tb = await ticket(B, room);
    at(base + 270 * SEC);
    expect((await leave(B, tb)).status).toBe(202);
    at(base + 290 * SEC);
    tb = await ticket(B, room);
    at(base + 295 * SEC);
    expect((await leave(B, tb)).status).toBe(202);

    // 5:01 (4:59 left): no new Captain and no reconnect (#61, #65).
    at(base + 301 * SEC);
    for (const s of [B, C]) {
      const r = await request(h.server)
        .post('/matches/tickets')
        .set(auth(s))
        .send(ticketBody(s, room));
      expect(r.body).toMatchObject({
        statusCode: 409,
        code: 'CLUB_ROOM_ENDING',
      });
    }

    // Slot 2 (invite 7:50, 2:10 left): no invite in the last 3 min (#62).
    at(base + 420 * SEC);
    const w = (await call('get', A, ta, 'club')).body.data;
    const s2 = w.slots.find((s: any) => s.slot === 2);
    expect(s2).toMatchObject({ invitable: false });
    at(s2.invite_at - v.epoch + base + 5 * SEC);
    const late = await call('post', A, ta, 'club/slots/2/accept');
    expect(late.body).toMatchObject({
      statusCode: 409,
      code: 'CLUB_INVITE_CLOSED',
    });

    // 0:00: the room closes for everyone; the visit summary says room ended.
    at(base + 600 * SEC);
    await h.app.get(MatchService).processDeadline(ta.claims.match_id);
    await h.app.get(MatchSettleService).settleMatch(ta.claims.match_id);
    const ra = await settled(A, ta.claims.match_id);
    expect(ra.status).toBe('settled');
    expect(ra.club).toMatchObject({ room_ended: true });
    const rb = await settled(B, tb.claims.match_id);
    expect(rb.club).toMatchObject({ room_ended: false });
    roomMin = null;
  }, 300_000);

  it('challenge invite: only accepted Captains are ranked; ≥ 2 accepted pay; Exit Car leaves it; passengers get no invite (#15–17, #32)', async () => {
    const room = newRoom();
    const base = 30 * 60 * SEC;
    at(base);
    for (const s of [A, B, C]) await openSession(s);
    await h.connection
      .collection('daily_counters')
      .updateMany(
        { key: 'club_rc', userId: { $in: [oid(A), oid(B), oid(C)] } },
        { $set: { count: 0 } },
      );
    const ta = await ticket(A, room);
    const tb = await ticket(B, room);
    const tc = await ticket(C, room);
    const v = (await call('get', A, ta, 'club')).body.data;
    const roamT = v.roam_s * 20;
    const cycleT = (v.roam_s + v.challenge_s) * 20;
    const s0 = roamT;
    const s1 = roamT + cycleT;
    const end0 = s0 + v.challenge_s * 20;
    const end1 = s1 + v.challenge_s * 20;
    const startMs = (k: number) =>
      v.epoch + (v.roam_s + k * (v.roam_s + v.challenge_s)) * SEC;
    const atMs = (ms: number) => {
      clock.value = new Date(ms);
    };

    // Slot 0: A and B accept (twice = idempotent), C does not.
    atMs(startMs(0) - 6 * SEC);
    for (const [s, t] of [
      [A, ta],
      [B, tb],
      [A, ta],
    ] as [GuestSession, Ticket][]) {
      expect((await call('post', s, t, 'club/slots/0/accept')).status).toBe(
        200,
      );
    }
    const w0 = (await call('get', B, tb, 'club')).body.data.slots[0];
    expect(w0).toMatchObject({ accepted: true, accepted_count: 2 });
    expect((await call('get', C, tc, 'club')).body.data.slots[0]).toMatchObject(
      {
        accepted: false,
        accepted_count: 2,
      },
    );

    // Slot 1: A and B accept; B gets out of the car during it (#32).
    atMs(startMs(1) - 4 * SEC);
    expect((await call('post', A, ta, 'club/slots/1/accept')).status).toBe(200);
    expect((await call('post', B, tb, 'club/slots/1/accept')).status).toBe(200);
    atMs(startMs(1) + 20 * SEC);
    expect((await car(B, tb, 'exit', `home:${B.playerId}`)).status).toBe(200);

    // Everybody drives both slots (C the longest): only accepters rank.
    atMs(v.epoch + (end1 / 20 + 1) * SEC);
    const sa = drive(
      track(
        [
          { at: s0 + 40, s: 3 },
          { at: s1 + 40, s: 3 },
        ],
        end1,
      ),
      { x: 0 },
    );
    const sb = drive(
      track(
        [
          { at: s0 + 40, s: 2 },
          { at: s1 + 40, s: 5 },
        ],
        end1,
      ),
      { x: 5_000_000 },
    );
    const sc = drive(
      track(
        [
          { at: s0 + 40, s: 6 },
          { at: s1 + 40, s: 6 },
        ],
        end1,
      ),
      { x: 10_000_000 },
    );
    await stream(A, ta, sa);
    await stream(B, tb, sb);
    await stream(C, tc, sc);

    const r0 = (await call('post', A, ta, 'club/slots/0')).body.data;
    expect(r0.result).toMatchObject({ paid: true, humans: 2, entered: true });
    expect(
      r0.result.rows.map((r: any) => [r.position, r.prize_rc, r.me]),
    ).toEqual([
      [1, 3, true],
      [2, 2, false],
    ]);
    const c0 = (await call('post', C, tc, 'club/slots/0')).body.data;
    expect(c0.result).toMatchObject({ entered: false, me: null });

    // Slot 1: B left the challenge → only A took part → 1 human, no RC.
    const r1 = (await call('post', A, ta, 'club/slots/1')).body.data;
    expect(r1.result).toMatchObject({ paid: false, humans: 1 });
    expect(
      r1.result.rows.map((r: any) => [r.position, r.prize_rc, r.me]),
    ).toEqual([[1, 0, true]]);
    const b1 = (await call('post', B, tb, 'club/slots/1')).body.data;
    expect(b1.result).toMatchObject({ entered: false, me: null });
    expect(await clubLedger(C)).toHaveLength(0);

    // Passenger: no invite (#15). A drives, C rides with A.
    const k = r1.slot + 1;
    atMs(startMs(k) - 30 * SEC);
    expect((await car(A, ta, 'enter', `home:${A.playerId}`)).status).toBe(200);
    expect((await car(C, tc, 'enter', `home:${A.playerId}`, true)).status).toBe(
      200,
    );
    atMs(startMs(k) - 5 * SEC);
    const p = await call('post', C, tc, `club/slots/${k}/accept`);
    expect(p.body).toMatchObject({
      statusCode: 409,
      code: 'CLUB_INVITE_DRIVERS_ONLY',
    });

    for (const [s, t] of [
      [C, tc],
      [B, tb],
      [A, ta],
    ] as [GuestSession, Ticket][]) {
      await leave(s, t);
    }
  }, 300_000);
});
