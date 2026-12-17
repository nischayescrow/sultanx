/**
 * G04 Drift Club rooms against the development Mongo + Redis (full app, guest
 * accounts, real HTTP: play session → club ticket → signed telemetry →
 * challenge result → leave → session summary). The clock is virtual.
 * - DC-R15/R17: 60 s challenge after 120 s free roam; top 3 win 3 / 2 / 1 RC,
 *   a tie shares the higher prize; ranked by the server from telemetry.
 * - RC only in public rooms with ≥ 2 human Captains; 30 RC paid a Riyadh day
 *   (partial credit at the cap); no Base pay, EXP, LXP or RXP.
 * - Room closed mid-challenge → cancelled, 0 RC (DC-R12).
 * - Car Grab slot from `club_car_grab.grab_slot_frequency` (DC-R20).
 * - A leaving Captain is settled at once with the visit summary (PST-12);
 *   ACH-006 / ACH-007 count in public rooms.
 * - The room rolls onto a new match record after 8 visits, same clock.
 * Guests, matches, telemetry, club slots, ledger rows and counters made here
 * are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=g04-drift-club --testPathIgnorePatterns=prod-live-api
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
  sliceSamples,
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

describe('G04 Drift Club (e2e)', () => {
  let h: E2eHarness;
  const scoring = new ScoringService();
  const clock = { value: T0 };
  const matchIds: string[] = [];
  const rooms: string[] = [];
  let reqSeq = 0;
  let fusionSeq = 0;
  let realGet: RemoteConfigService['get'];
  let grabOverride: Record<string, unknown> | null = null;
  /** BF28: a Prosperity Index in force for one test (in memory; dev config untouched). */
  let prosperityOverride: number | null = null;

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
    const room = `fs-g04-${Date.now().toString(36)}-${++fusionSeq}`;
    rooms.push(room);
    return room;
  };

  async function ticket(s: GuestSession, room: string): Promise<Ticket> {
    const res = await request(h.server)
      .post('/matches/tickets')
      .set(auth(s))
      .send({
        request_id: `7f1c2c5e-3c1a-4b7e-9a4f-${(Date.now() * 100 + ++reqSeq).toString(16).slice(-12).padStart(12, '0')}`,
        play_session_id: sessions.get(s.mongoId),
        client_build: 120,
        mode: 'drift_club',
        room_kind: 'auto',
        fusion_session: room,
      });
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
  let view: Record<string, any>;

  beforeAll(async () => {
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
      if (key === 'prosperity' && prosperityOverride !== null) {
        return {
          ...(value as object),
          changes: [
            {
              index: prosperityOverride,
              effective_from: '2026-01-01T00:00:00.000Z',
              emergency: false,
              statement: { en: 'BF28 e2e', ar: '' },
              disclosure: null,
            },
          ],
          source_fine_tune: {
            match: 1,
            mission: 1,
            daily_bonus: 1,
            club_challenge: 1,
            milestone: 1,
          },
          applies_to: [
            'match',
            'mission',
            'daily_bonus',
            'club_challenge',
            'milestone',
          ],
        };
      }
      return key === 'club_car_grab' && grabOverride
        ? { ...(value as object), ...grabOverride }
        : value;
    }) as never);
    A = await h.auth('g04-a');
    B = await h.auth('g04-b');
    C = await h.auth('g04-c');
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

  it('public room, 2 Captains: server-ranked 3 / 2 RC, a tie pays both 3, no Base pay, visit summary on leave', async () => {
    const room = newRoom();
    at(0);
    const ta = await ticket(A, room);
    at(2 * SEC);
    const tb = await ticket(B, room);
    expect(tb.claims.match_id).toBe(ta.claims.match_id);
    // B joined 2 s into the live room: its telemetry starts at tick 40.
    expect((await call('get', B, tb, 'club')).body.data.join_tick).toBe(40);
    await accept(0, [A, ta], [B, tb]);
    await accept(1, [A, ta], [B, tb]);

    view = (await call('get', A, ta, 'club')).body.data;
    expect(view).toMatchObject({
      room,
      public: true,
      humans: 2,
      min_humans: 2,
    });
    expect(view.prizes_rc).toEqual([3, 2, 1]);
    expect(view.players.map((p: any) => p.user_id)).toEqual([
      A.mongoId,
      B.mongoId,
    ]);
    expect(view.players[0].player_id).toMatch(/^\d{10}$/);
    expect(view.slots[0]).toMatchObject({ slot: 0, kind: 'challenge' });
    expect(['CH-01', 'CH-02']).toContain(view.slots[0].challenge_id);
    const roamT = view.roam_s * 20;
    const cycleT = (view.roam_s + view.challenge_s) * 20;
    const s0 = roamT; // slot 0 challenge starts
    const s1 = roamT + cycleT; // slot 1
    const end1 = s1 + view.challenge_s * 20;

    // A: 4 s in slot 0, 2 s in slot 1; B: 3 s in slot 0, 2 s in slot 1 (tie).
    const sa = drive(
      track(
        [
          { at: s0 + 40, s: 4 },
          { at: s1 + 40, s: 2 },
        ],
        end1,
      ),
      { x: 0 },
    );
    // B's drive from its join tick (40).
    const full = drive(
      track(
        [
          { at: s0 + 40, s: 3 },
          { at: s1 + 40, s: 2 },
        ],
        end1,
      ),
      { x: 5_000_000 },
    );
    const sb = sliceSamples(full, 40, end1);

    // Before the end: too early.
    at((s0 / 20 + 10) * SEC);
    const early = await call('post', A, ta, 'club/slots/0');
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('CLUB_TOO_EARLY');

    at((end1 / 20 + 1) * SEC);
    await stream(A, ta, sa);
    await stream(B, tb, sb, { tickStart: 40 });

    // Live standings (display) at the end agree with the result.
    const live = (await call('get', B, tb, 'club/slots/0/live')).body.data;
    expect(live.rows.map((r: any) => [r.position, r.prize_rc, r.me])).toEqual([
      [1, 3, false],
      [2, 2, true],
    ]);

    const r0 = (await call('post', A, ta, 'club/slots/0')).body.data;
    expect(r0).toMatchObject({ slot: 0, kind: 'challenge', state: 'settled' });
    expect(r0.result).toMatchObject({ paid: true, humans: 2, entered: true });
    expect(r0.result.rows.map((r: any) => [r.position, r.prize_rc])).toEqual([
      [1, 3],
      [2, 2],
    ]);
    expect(r0.result.me).toMatchObject({ position: 1, prize_rc: 3 });
    expect(r0.result.rows[0].value).toBe(
      r0.challenge_id === 'CH-01' ? 4_000 : 400,
    );
    // Every later call reads the stored result (no second grant).
    const again = (await call('post', B, tb, 'club/slots/0')).body.data;
    expect(again.result.me).toMatchObject({ position: 2, prize_rc: 2 });
    expect(again.result.rows).toEqual(
      r0.result.rows.map((r: any) => ({ ...r, me: !r.me })),
    );

    const r1 = (await call('post', B, tb, 'club/slots/1')).body.data;
    expect(r1.result.rows.map((r: any) => [r.position, r.prize_rc])).toEqual([
      [1, 3],
      [1, 3],
    ]);

    expect((await clubLedger(A)).map((t) => t.meta?.position).sort()).toEqual([
      1, 1,
    ]);
    expect((await clubLedger(B)).length).toBe(2);
    expect(await counter(A)).toBe(6);
    expect(await counter(B)).toBe(5);
    expect(r1.result.rc).toMatchObject({ today: 5, cap: 30, capped: false });

    // B leaves: settled at once (room still live), the visit summary.
    expect((await leave(B, tb, sb)).status).toBe(202);
    const rb = await settled(B, tb.claims.match_id);
    expect(rb).toMatchObject({ status: 'settled', mode: 'drift_club' });
    expect(rb.exp.final).toBe(0);
    expect(rb.rc).toMatchObject({
      base: 5,
      base_pay: 0,
      from_exp: 0,
      cap: 30,
      today: 5,
    });
    expect(rb.lxp.granted).toBe(0);
    expect(rb.rxp).toBeNull();
    expect(rb.club).toMatchObject({
      public: true,
      challenges_played: 2,
      won: 1,
      second: 1,
      third: 0,
      rc_counted: 5,
      rc_before: 0,
      rc_today: 5,
      cap: 30,
    });

    // A leaves last: the room ends and settles.
    expect((await leave(A, ta, sa)).status).toBe(202);
    await h.app.get(MatchSettleService).settleMatch(ta.claims.match_id);
    const ra = await settled(A, ta.claims.match_id);
    expect(ra.status).toBe('settled');
    expect(ra.club).toMatchObject({
      challenges_played: 2,
      won: 2,
      rc_counted: 6,
    });
    const ach = (ra.progress?.achievements ?? []) as any[];
    expect(ach.find((x) => x.id === 'ACH-006')).toMatchObject({
      before: 0,
      after: 2,
    });
    expect(ach.find((x) => x.id === 'ACH-007')?.after).toBeGreaterThan(0);
  }, 300_000);

  it('1 human in a public room: ranked, no prize; room empty at the end → cancelled', async () => {
    const room = newRoom();
    at(10 * 60 * SEC);
    const tc = await ticket(C, room);
    await accept(0, [C, tc]);
    const v = (await call('get', C, tc, 'club')).body.data;
    const s0 = v.roam_s * 20;
    const end0 = s0 + v.challenge_s * 20;
    at(10 * 60 * SEC + (end0 / 20 + 1) * SEC);
    await stream(C, tc, drive(track([{ at: s0 + 40, s: 3 }], end0), { x: 0 }));
    const r0 = (await call('post', C, tc, 'club/slots/0')).body.data;
    expect(r0.result).toMatchObject({ paid: false, humans: 1 });
    expect(r0.result.me).toMatchObject({
      position: 1,
      prize_rc: 0,
      granted_rc: 0,
    });
    expect(await clubLedger(C)).toHaveLength(0);

    // C leaves during slot 1: nobody is in the room at its end → cancelled, 0 RC.
    const end1 = end0 + (v.roam_s + v.challenge_s) * 20;
    at(10 * 60 * SEC + ((end1 - 100) / 20) * SEC);
    expect((await leave(C, tc)).status).toBe(202);
    at(10 * 60 * SEC + (end1 / 20 + 1) * SEC);
    const r1 = (await call('post', C, tc, 'club/slots/1')).body.data;
    expect(r1).toMatchObject({ state: 'cancelled' });
    expect(r1.result.rows).toEqual([]);
  }, 300_000);

  it('daily cap: partial credit up to 30 RC paid (DC-R9/R10), then "limit reached"', async () => {
    await h.connection
      .collection('daily_counters')
      .updateOne({ key: 'club_rc', userId: oid(A) }, { $set: { count: 29 } });
    const room = newRoom();
    const base = 20 * 60 * SEC;
    at(base);
    const ta = await ticket(A, room);
    const tb = await ticket(B, room);
    await accept(0, [A, ta], [B, tb]);
    const v = (await call('get', A, ta, 'club')).body.data;
    const s0 = v.roam_s * 20;
    const end0 = s0 + v.challenge_s * 20;
    at(base + (end0 / 20 + 1) * SEC);
    await stream(A, ta, drive(track([{ at: s0 + 40, s: 4 }], end0), { x: 0 }));
    await stream(
      B,
      tb,
      drive(track([{ at: s0 + 40, s: 2 }], end0), { x: 5_000_000 }),
    );
    const r = (await call('post', A, ta, 'club/slots/0')).body.data;
    expect(r.result.me).toMatchObject({
      position: 1,
      prize_rc: 3,
      capped: true,
    });
    expect(r.result.rc).toMatchObject({ today: 30, capped: true });
    const row = (await clubLedger(A)).find(
      (t) => t.meta?.match_id === ta.claims.match_id,
    );
    expect(row?.meta?.position).toBe(1);
    await leave(B, tb);
    await leave(A, ta);
  }, 300_000);

  it('BF28 · Drift Club #9 at Prosperity ×1.5: the cap counts RC paid (28 + 3 RC prize → 4 paid → cut to 2)', async () => {
    const dayKey = h.app.get(ClockService).dayKey();
    const counters = h.connection.collection('daily_counters');
    const setCount = (s: GuestSession, count: number) =>
      counters.updateOne(
        { key: 'club_rc', userId: oid(s), dayKey },
        { $set: { count } },
        { upsert: true },
      );
    await setCount(A, 28);
    await setCount(B, 0);
    prosperityOverride = 1.5;
    try {
      const room = newRoom();
      const base = 30 * 60 * SEC;
      at(base);
      const ta = await ticket(A, room);
      const tb = await ticket(B, room);
      await accept(0, [A, ta], [B, tb]);
      const v = (await call('get', A, ta, 'club')).body.data;
      const s0 = v.roam_s * 20;
      const end0 = s0 + v.challenge_s * 20;
      at(base + (end0 / 20 + 1) * SEC);
      await stream(
        A,
        ta,
        drive(track([{ at: s0 + 40, s: 4 }], end0), { x: 0 }),
      );
      await stream(
        B,
        tb,
        drive(track([{ at: s0 + 40, s: 2 }], end0), { x: 5_000_000 }),
      );
      // A: 1st, 3 RC × 1.5 = 4 paid, only 2 left under the cap.
      const ra = (await call('post', A, ta, 'club/slots/0')).body.data;
      expect(ra.result.me).toMatchObject({
        position: 1,
        prize_rc: 3,
        granted_rc: 2,
        capped: true,
      });
      expect(ra.result.rc).toMatchObject({ today: 30, cap: 30, capped: true });
      // B: 2nd, 2 RC × 1.5 = 3 paid; the counter (HUD 'x / 30 RC today') moves by 3, not 2.
      const rb = (await call('post', B, tb, 'club/slots/0')).body.data;
      expect(rb.result.me).toMatchObject({
        position: 2,
        prize_rc: 2,
        granted_rc: 3,
        capped: false,
      });
      expect(rb.result.rc).toMatchObject({ today: 3, capped: false });
      const hud = (await call('get', B, tb, 'club')).body.data;
      expect(hud.rc).toMatchObject({ today: 3, cap: 30 });
      const row = (await clubLedger(A)).find(
        (t) => t.meta?.match_id === ta.claims.match_id && t.meta?.cap_cut,
      );
      expect(row).toMatchObject({ amount: 2, base: 3, prosperityIndex: 1.5 });
      await leave(B, tb);
      await leave(A, ta);
    } finally {
      prosperityOverride = null;
    }
  }, 300_000);

  it('Car Grab on every Nth slot from club_car_grab (frequency 3 here); a grab slot pays nothing', async () => {
    grabOverride = {
      grab_slot_frequency: 3,
      car_stack: ['CAR-001', 'CAR-002'],
      min_room_players: 2,
      announce_lead_s: 30,
      active_window: null,
    };
    try {
      const room = newRoom();
      const base = 40 * 60 * SEC;
      at(base);
      const ta = await ticket(A, room);
      const tb = await ticket(B, room);
      const v = (await call('get', A, ta, 'club')).body.data;
      expect(v.grab).toMatchObject({ slot_frequency: 3, announce_lead_s: 30 });
      const cycle = v.roam_s + v.challenge_s;
      // Slot 2 is the grab candidate: undecided before its announce time …
      at(base + (v.roam_s + 2 * cycle - 60) * SEC);
      let w = (await call('get', A, ta, 'club')).body.data;
      const slot2 = w.slots.find((s: any) => s.slot === 2);
      expect(slot2).toMatchObject({ grab_candidate: true, kind: null });
      expect(slot2.announce_at).toBe(slot2.starts_at - 30 * SEC);
      // … decided at it: a Car Grab with the first car of the stack.
      at(base + (v.roam_s + 2 * cycle - 30) * SEC);
      w = (await call('get', B, tb, 'club')).body.data;
      expect(w.slots.find((s: any) => s.slot === 2)).toMatchObject({
        kind: 'grab',
        car: 'CAR-001',
        car_index: 0,
        challenge_id: null,
      });
      at(base + (v.roam_s + 2 * cycle + v.challenge_s + 1) * SEC);
      const r = (await call('post', A, ta, 'club/slots/2')).body.data;
      expect(r).toMatchObject({ kind: 'grab', state: 'decided' });
      expect(r.result.rows).toEqual([]);
      await leave(B, tb);
      await leave(A, ta);
    } finally {
      grabOverride = null;
    }
  }, 300_000);

  it('a room rolls onto a new match record after 8 visits, keeping its clock', async () => {
    const room = newRoom();
    const base = 60 * 60 * SEC;
    at(base);
    const tb = await ticket(B, room);
    const first = tb.claims.match_id;
    let ta = await ticket(A, room);
    for (let i = 0; i < 6; i++) {
      at(base + (i + 1) * SEC);
      await leave(A, ta);
      ta = await ticket(A, room);
    }
    expect(ta.claims.match_id).toBe(first); // 8 visits on the first record
    expect(ta.claims.slot).toBe(7);
    at(base + 10 * SEC);
    await leave(A, ta);
    const next = await ticket(A, room); // 9th visit
    expect(next.claims.match_id).not.toBe(first);
    expect(next.claims.slot).toBe(0);
    const v1 = (await call('get', B, tb, 'club')).body.data;
    const v2 = (await call('get', A, next, 'club')).body.data;
    expect(v2.epoch).toBe(v1.epoch);
    expect(v2.room).toBe(room);
    // The 9th visit opened the new record: tick 0, streams from 0.
    expect(v2.join_tick).toBe(0);
    expect(v1.started_at).toBe(v1.epoch);
    expect(v2.humans).toBe(2);
    await leave(A, next);
    await leave(B, tb);
    await h.app.get(MatchService).processDeadline(first);
  }, 300_000);

  it('exit / enter car: the server confirms, first Enter wins, one key per Captain, locked cars refused (#22–25, #30–38)', async () => {
    grabOverride = {
      grab_slot_frequency: 3,
      car_stack: ['CAR-001'],
      min_room_players: 2,
      announce_lead_s: 30,
      active_window: null,
    };
    try {
      const room = newRoom();
      const base = 70 * 60 * SEC;
      at(base);
      // play sessions idle out under the test clock: fresh ones for this visit
      for (const s of [A, B, C]) await openSession(s);
      const ta = await ticket(A, room);
      const tb = await ticket(B, room);
      const tc = await ticket(C, room);
      const car = (s: GuestSession, t: Ticket, action: string, c: string) =>
        call('post', s, t, 'club/car', { action, car: c });
      const homeA = `home:${A.playerId}`;

      // Own car: the key is the Captain's on joining; a seated car is taken.
      let r = await car(A, ta, 'enter', homeA);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        holder: A.playerId,
        driver: A.playerId,
        released: null,
      });
      r = await car(B, tb, 'enter', homeA);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CLUB_CAR_TAKEN');
      // Parked and held: locked to others (#35); only the holder unlocks.
      expect((await car(A, ta, 'exit', homeA)).body.data.driver).toBe('');
      r = await car(B, tb, 'enter', homeA);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CLUB_CAR_LOCKED');
      expect((await car(B, tb, 'unlock', homeA)).body.code).toBe(
        'CLUB_CAR_NOT_HELD',
      );
      expect((await car(A, ta, 'unlock', homeA)).body.data.holder).toBe('');

      // Two Captains at the open car at once: the first the server receives wins (#38),
      // and the winner's own car opens (one-key rule #24).
      const both = await Promise.all([
        car(B, tb, 'enter', homeA),
        car(C, tc, 'enter', homeA),
      ]);
      const won = both.filter((x) => x.status === 200);
      expect(won).toHaveLength(1);
      expect(both.filter((x) => x.status === 409)).toHaveLength(1);
      const [winner, wt, other, ot] =
        won[0] === both[0] ? [B, tb, C, tc] : [C, tc, B, tb];
      expect(won[0].body.data).toMatchObject({
        holder: winner.playerId,
        released: `home:${winner.playerId}`,
      });
      expect((await car(A, ta, 'lock', homeA)).body.code).toBe(
        'CLUB_CAR_NOT_HELD',
      );
      // The winner's own car is open now: the other Captain borrows it.
      r = await car(other, ot, 'enter', `home:${winner.playerId}`);
      expect(r.status).toBe(200);
      expect(r.body.data.released).toBe(`home:${other.playerId}`);
      // Lock claims an open car without driving it (#25 / #36).
      r = await car(A, ta, 'lock', `home:${other.playerId}`);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ holder: A.playerId, driver: '' });
      expect((await car(winner, wt, 'exit', homeA)).status).toBe(200);

      // Ride (#39–47): only a driven car, one passenger, no key changes hands,
      // the driver cannot refuse, a driver who exits leaves the passenger in.
      const ride = (s: GuestSession, t: Ticket, c: string) =>
        call('post', s, t, 'club/car', {
          action: 'enter',
          car: c,
          passenger: true,
        });
      const homeO = `home:${other.playerId}`;
      r = await ride(A, ta, homeO);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CLUB_RIDE_NO_DRIVER');
      expect((await car(other, ot, 'enter', homeO)).status).toBe(409); // A locked it
      expect((await car(A, ta, 'unlock', homeO)).status).toBe(200);
      expect((await car(other, ot, 'enter', homeO)).body.data.driver).toBe(
        other.playerId,
      );
      r = await ride(A, ta, homeO);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        driver: other.playerId,
        passenger: A.playerId,
        holder: other.playerId,
        released: null,
      });
      r = await ride(winner, wt, homeO);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CLUB_SEAT_TAKEN');
      r = await car(other, ot, 'exit', homeO);
      expect(r.body.data).toMatchObject({ driver: '', passenger: A.playerId });
      r = await car(A, ta, 'exit', homeO);
      expect(r.body.data).toMatchObject({ driver: '', passenger: '' });

      // One seat per Captain across both seats; a repeat Ride is idempotent;
      // the driver cannot ride their own car.
      const homeW = `home:${winner.playerId}`; // opened when `other` claimed homeO
      expect((await car(other, ot, 'enter', homeO)).body.data.driver).toBe(
        other.playerId,
      );
      expect((await ride(A, ta, homeO)).status).toBe(200);
      r = await ride(A, ta, homeO);
      expect(r.status).toBe(200);
      expect(r.body.data.passenger).toBe(A.playerId);
      r = await ride(other, ot, homeO);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CLUB_RIDE_NO_DRIVER');
      // The passenger takes another car's driver seat: their passenger seat frees.
      r = await car(A, ta, 'enter', homeW);
      expect(r.status).toBe(200);
      expect(r.body.data.driver).toBe(A.playerId);
      r = await ride(winner, wt, homeO);
      expect(r.status).toBe(200);
      expect(r.body.data.passenger).toBe(winner.playerId);
      // A driver who rides another car frees their driver seat; their car keeps its passenger.
      r = await ride(other, ot, homeW);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        driver: A.playerId,
        passenger: other.playerId,
      });
      r = await car(other, ot, 'lock', homeO); // the key holder: a no-op that reads the seats
      expect(r.body.data).toMatchObject({
        holder: other.playerId,
        driver: '',
        passenger: winner.playerId,
      });
      for (const [s, t, c] of [
        [winner, wt, homeO],
        [other, ot, homeW],
        [A, ta, homeW],
      ] as const)
        expect((await car(s, t, 'exit', c)).status).toBe(200);

      // Car Grab: the spawn car of a decided grab slot starts open; first in wins it (#22).
      const v = (await call('get', A, ta, 'club')).body.data;
      const cycle = v.roam_s + v.challenge_s;
      at(base + (v.roam_s + 2 * cycle - 30) * SEC);
      await call('get', A, ta, 'club');
      const grab = await Promise.all([
        car(B, tb, 'enter', 'grab:2'),
        car(C, tc, 'enter', 'grab:2'),
      ]);
      expect(grab.filter((x) => x.status === 200)).toHaveLength(1);
      expect(grab.filter((x) => x.status === 409)).toHaveLength(1);

      // Not a car of this room.
      expect((await car(A, ta, 'enter', 'grab:1')).body.code).toBe(
        'CLUB_CAR_UNKNOWN',
      );
      expect((await car(A, ta, 'enter', 'home:1000000001')).body.code).toBe(
        'CLUB_CAR_UNKNOWN',
      );
      expect((await car(A, ta, 'enter', 'car-7')).status).toBe(400);

      await leave(C, tc);
      await leave(B, tb);
      await leave(A, ta);
    } finally {
      grabOverride = null;
    }
  }, 300_000);

  /** Both Captains start the day's club RC from 0 (earlier tests used the cap). */
  const resetCounters = () =>
    h.connection
      .collection('daily_counters')
      .updateMany(
        { key: 'club_rc', userId: { $in: [oid(A), oid(B)] } },
        { $set: { count: 0 } },
      );

  /**
   * A and B in `room` from `base`; slot 0 with A's 4 s drift and B's drive.
   * Returns slot 0's result (asked by A) once both left.
   */
  async function playSlot0(
    room: string,
    base: number,
    b: { samples: (s0: number, end0: number) => Samples; badHud?: boolean },
  ) {
    at(base);
    const ta = await ticket(A, room);
    const tb = await ticket(B, room);
    await accept(0, [A, ta], [B, tb]);
    const v = (await call('get', A, ta, 'club')).body.data;
    const s0 = v.roam_s * 20;
    const end0 = s0 + v.challenge_s * 20;
    at(base + (end0 / 20 + 1) * SEC);
    await stream(A, ta, drive(track([{ at: s0 + 40, s: 4 }], end0), { x: 0 }));
    await stream(B, tb, b.samples(s0, end0), { badHud: b.badHud });
    const ra = (await call('post', A, ta, 'club/slots/0')).body.data;
    const rb = (await call('post', B, tb, 'club/slots/0')).body.data;
    await leave(B, tb);
    await leave(A, ta);
    return { v, ra, rb, matchId: ta.claims.match_id as string };
  }

  const honestB = (s0: number, end0: number) =>
    drive(track([{ at: s0 + 40, s: 2 }], end0), { x: 5_000_000 });

  it('a Fusion session name used again by a later room: new clock, its own slots, ranked and paid again', async () => {
    await resetCounters();
    const room = newRoom();
    const first = await playSlot0(room, 80 * 60 * SEC, { samples: honestB });
    const second = await playSlot0(room, 100 * 60 * SEC, { samples: honestB });

    expect(second.matchId).not.toBe(first.matchId);
    expect(second.v.epoch).not.toBe(first.v.epoch);
    // the later room's slot 0 is its own (not the earlier room's stored result)
    expect(second.ra.starts_at).toBe(second.v.epoch + second.v.roam_s * SEC);
    expect(second.ra.starts_at).not.toBe(first.ra.starts_at);
    for (const r of [first.ra, second.ra]) {
      expect(r).toMatchObject({ state: 'settled' });
      expect(r.result.me).toMatchObject({
        position: 1,
        prize_rc: 3,
        granted_rc: 3,
      });
    }
    const paidTo = async (s: GuestSession) =>
      (await clubLedger(s))
        .filter((t) =>
          [first.matchId, second.matchId].includes(t.meta?.match_id),
        )
        .map((t) => t.meta?.match_id)
        .sort();
    expect(await paidTo(A)).toEqual([first.matchId, second.matchId].sort());
    expect(await paidTo(B)).toEqual([first.matchId, second.matchId].sort());
    expect(
      await h.connection
        .collection('club_slots')
        .countDocuments({ room, slot: 0 }),
    ).toBe(2);
  }, 300_000);

  it('anti-cheat before challenge RC: a voided Captain (320 km/h) does not place, the others move up', async () => {
    await resetCounters();
    const room = newRoom();
    // B "wins" with a 6 s drift at 320 km/h (over the physics cap → void)
    const cheat = (s0: number, end0: number) =>
      drive(
        [
          { ticks: s0 + 40, kmh: 60, deg: 5 },
          { ticks: 120, kmh: 320, deg: 20 },
          { ticks: end0 - s0 - 160, kmh: 60, deg: 5 },
        ],
        { x: 5_000_000 },
      );
    const { ra, rb, matchId } = await playSlot0(room, 120 * 60 * SEC, {
      samples: cheat,
    });
    expect(ra).toMatchObject({ state: 'settled' });
    expect(ra.result.humans).toBe(2);
    expect(
      ra.result.rows.map((r: any) => [r.position, r.prize_rc, r.me]),
    ).toEqual([[1, 3, true]]);
    expect(rb.result.me).toBeNull();
    expect(
      (await clubLedger(B)).filter((t) => t.meta?.match_id === matchId),
    ).toHaveLength(0);
    expect(
      (await clubLedger(A)).filter((t) => t.meta?.match_id === matchId),
    ).toHaveLength(1);
  }, 300_000);

  it('anti-cheat before challenge RC: a held Captain (HUD off) places but is not paid; the rest are paid', async () => {
    await resetCounters();
    const room = newRoom();
    // B has the longest drift (6 s) but its HUD totals do not match the score
    const { ra, rb, matchId } = await playSlot0(room, 140 * 60 * SEC, {
      samples: (s0, end0) =>
        drive(track([{ at: s0 + 40, s: 6 }], end0), { x: 5_000_000 }),
      badHud: true,
    });
    expect(
      ra.result.rows.map((r: any) => [r.position, r.prize_rc, r.granted_rc]),
    ).toEqual([
      [1, 3, 0],
      [2, 2, 2],
    ]);
    expect(rb.result.me).toMatchObject({
      position: 1,
      prize_rc: 3,
      granted_rc: 0,
      withheld: true,
    });
    expect(ra.result.me).toMatchObject({
      position: 2,
      granted_rc: 2,
      withheld: false,
    });
    expect(
      (await clubLedger(B)).filter((t) => t.meta?.match_id === matchId),
    ).toHaveLength(0);
    expect(await counter(B)).toBe(0);
  }, 300_000);
  it('a Captain who leaves keeps no key or seat: the spawn car opens, one seat per Captain, their car is theirs again next visit (#22, #26–28)', async () => {
    grabOverride = {
      grab_slot_frequency: 3,
      car_stack: ['CAR-001'],
      min_room_players: 2,
      announce_lead_s: 30,
      active_window: null,
    };
    try {
      const room = newRoom();
      const base = 160 * 60 * SEC;
      at(base);
      for (const s of [A, B, C]) await openSession(s);
      const ta = await ticket(A, room);
      const tb = await ticket(B, room);
      const tc = await ticket(C, room);
      const car = (s: GuestSession, t: Ticket, action: string, c: string) =>
        call('post', s, t, 'club/car', { action, car: c });
      const homeA = `home:${A.playerId}`;
      const homeB = `home:${B.playerId}`;
      const homeC = `home:${C.playerId}`;

      // A drives their own car, then gets into B's open car with no Exit call:
      // A's own seat frees with the key (one seat per Captain).
      expect((await car(A, ta, 'enter', homeA)).status).toBe(200);
      expect((await car(B, tb, 'unlock', homeB)).status).toBe(200);
      let r = await car(A, ta, 'enter', homeB);
      expect(r.body.data).toMatchObject({
        holder: A.playerId,
        driver: A.playerId,
        released: homeA,
      });
      r = await car(C, tc, 'enter', homeA);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        holder: C.playerId,
        driver: C.playerId,
      });

      // C wins the Car Grab car and leaves the room driving it: the car
      // opens again and its seat frees (#22, #26).
      const v = (await call('get', A, ta, 'club')).body.data;
      const cycle = v.roam_s + v.challenge_s;
      at(base + (v.roam_s + 2 * cycle - 30) * SEC);
      await call('get', A, ta, 'club');
      expect((await car(C, tc, 'enter', 'grab:2')).status).toBe(200);
      expect((await leave(C, tc)).status).toBeLessThan(300);
      r = await car(C, tc, 'exit', 'grab:2');
      expect(r.status).toBe(410);
      expect(r.body.code).toBe('MATCH_LEFT');
      expect((await car(A, ta, 'enter', homeC)).body.code).toBe(
        'CLUB_CAR_UNKNOWN',
      );
      r = await car(B, tb, 'enter', 'grab:2');
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        holder: B.playerId,
        driver: B.playerId,
      });

      // C comes back: their own car is theirs again, locked to others (#28).
      const tc2 = await ticket(C, room);
      r = await car(A, ta, 'enter', homeC);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CLUB_CAR_LOCKED');
      r = await car(C, tc2, 'enter', homeC);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({
        holder: C.playerId,
        driver: C.playerId,
        released: null,
      });

      await leave(C, tc2);
      await leave(B, tb);
      await leave(A, ta);
    } finally {
      grabOverride = null;
    }
  }, 300_000);

  it('live standings: only the running slot (or next, in free roam) and earlier ones; no slot stored ahead of its time', async () => {
    const room = newRoom();
    at(180 * 60 * SEC);
    await openSession(A);
    const ta = await ticket(A, room);
    for (const k of [-1, 1, 123456]) {
      const r = await call('get', A, ta, `club/slots/${k}/live`);
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('CLUB_BAD_SLOT');
    }
    expect((await call('get', A, ta, 'club/slots/0/live')).status).toBe(200);
    const stored = await h.connection
      .collection('club_slots')
      .find({ room })
      .project({ slot: 1, _id: 0 })
      .toArray();
    expect(stored.map((x) => x.slot)).toEqual([0]);
    await leave(A, ta);
  }, 300_000);
});
