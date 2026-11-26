/**
 * M25 · Analytics transport + A/B on the full AppModule against the
 * development Mongo + Redis, with the GA4 sink ON (`ANALYTICS_SINK=ga4`,
 * dummy test stream) and a FAKE Measurement Protocol endpoint (the
 * transport's HTTP function is swapped; nothing leaves the machine):
 * - `POST /analytics/client`: 401 / 400 / 200; `ua_source` is set once; the
 *   newest install's instance ID wins;
 * - a purchase (IAP, fake validator), a spend (RC store buy) and a match
 *   (queued Drift Duel through the real settle) reach the sink as
 *   `iap_purchase` + `currency_earn`, `currency_spend` and `match_end`:
 *   UTC event time, the Captain's instance ID, internal user id, no PII;
 *   a Captain without an instance ID is never sent (log only);
 * - EX-026 Souk Catalog (LY-03): the B variant turns the Souk Catalog off
 *   for that Captain only, stable across calls; others keep it on.
 * - M25 round 2: the raw `utm_source` maps to `ua_source` (unknown =
 *   organic), set once; one match and one daily claim each send exactly one
 *   RC `currency_earn` (Q11); EV-039 exposure once per experiment with the
 *   `ab_group` and `is_test_account` user properties; account purge removes
 *   the exposure rows and drops the Captain's queued events (Nischay Q4).
 * The `ab` and `store` config reads are stubbed in-process (no config write
 * to the shared dev DB). Guests and every row the run wrote are removed;
 * the bought item's purchase counters are taken back.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand m25-analytics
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
import type { Samples } from '../src/modules/scoring/scoring.types';
import { WalletService } from '../src/modules/wallet/wallet.service';
import {
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { STORE_DEFAULTS } from '../src/modules/config/keys/store.schema';
import { DAILY_REWARD_DEFAULTS } from '../src/modules/config/keys/daily-reward.schema';
import { abSchema } from '../src/modules/config/keys/ab.schema';
import { AbService, assignUser } from '../src/modules/config/ab.service';
import { STORE_ITEMS } from '../src/modules/store/front/store-items';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import {
  AuthProviderStatus,
  AuthType,
} from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { ServerAnalyticsService } from '../src/modules/analytics/server-analytics.service';
import { AnalyticsExposureService } from '../src/modules/analytics/analytics-exposure.service';
import { AccountPurgeRegistry } from '../src/modules/account-purge/account-purge.registry';
import {
  GA4_MP_URL,
  Ga4Transport,
} from '../src/modules/analytics/ga4/ga4.transport';

const SEC = 1000;
const DAY = 86_400_000;
/** Store time (as in M17): a launched-store day, so the Souk has RC accessories. */
const STORE_DAY = new Date('2027-02-20T08:00:00.000Z');
const TICKS = { duel: 2_400 };
const RUN = `m25e2e${Date.now()}`;
/** Virtual clock base = real now, so events stay inside GA4's 72 h window. */
const T0 = new Date(Math.floor(Date.now() / SEC) * SEC);
/** Test-only stream values: never a real Firebase App ID or MP secret. */
const TEST_STREAM = {
  appId: '1:000000000000:android:0000000000e2e025',
  secret: 'e2e-dummy-not-a-secret',
};
const INSTANCE = {
  a: 'e2e25aaaaaaaaaaaaaaaaaaaaaaaaaaa',
  a2: 'e2e25aaaaaaaaaaaaaaaaaaaaaaaaab2',
  p: 'e2e25ppppppppppppppppppppppppppp',
};

type Mp = {
  app_instance_id: string;
  user_id: string;
  user_properties?: Record<string, { value: unknown }>;
  events: {
    name: string;
    params: Record<string, unknown>;
    timestamp_micros: number;
  }[];
};
type Ticket = {
  ticket: string;
  telemetry_key: string;
  claims: Record<string, any>;
};
type Drift = { s: number; kmh: number; deg: number };
type Card = { itemCode: string; priceRc: number | null };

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

/** EX-026 (A/B Roadmap, LY-03): Souk Catalog tab on (A, control) / off (B). */
const AB_EX026 = abSchema.parse({
  experiments: [
    {
      exp_id: 'EX-026',
      name: 'Souk Catalog tab',
      layer: 'LY-03',
      unit: 'user',
      state: 'running',
      traffic_bp: 5_000,
      variants: [
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        {
          id: 'B',
          control: false,
          weight_bp: 5_000,
          params: { 'store.souk_catalog_enabled': false },
        },
      ],
    },
  ],
});

/** Param keys that would carry personal data (Analytics Rules #23). */
const PII_PARAM = /email|phone|name|device|ip_?addr|address|birth|password/i;

describe('M25 analytics transport + EX-026 (e2e, fake GA4 sink)', () => {
  let h: E2eHarness;
  let transport: Ga4Transport;
  let settle: MatchSettleService;
  let wallet: WalletService;
  const scoring = new ScoringService();
  const clock = { value: T0 };
  const sent: { url: string; body: Mp }[] = [];
  const records: {
    name: string;
    userId: string;
    at: string;
    params: Record<string, unknown>;
  }[] = [];
  const guests: GuestSession[] = [];
  const matchIds: string[] = [];
  const bought: string[] = [];
  const startedAt = new Date();
  const sessions = new Map<string, string>();
  let fusionSeq = 0;
  let reqSeq = 0;
  let abSpy: jest.SpyInstance | null = null;
  const prev = {
    sink: process.env.ANALYTICS_SINK,
    appId: process.env.GA4_ANDROID_FIREBASE_APP_ID,
    secret: process.env.GA4_ANDROID_API_SECRET,
    tx: process.env.MONGO_TRANSACTIONS,
    validator: process.env.IAP_VALIDATOR,
    storeOffset: process.env.STORE_TIME_OFFSET_DAYS,
  };

  const at = (ms: number) => {
    clock.value = new Date(T0.getTime() + ms);
  };
  const auth = (s: GuestSession) => ({
    Authorization: `Bearer ${s.accessToken}`,
  });
  const call = (
    s: GuestSession,
    method: 'get' | 'post' | 'patch',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(auth(s));
    return body ? r.send(body) : r;
  };
  const report = (s: GuestSession, body: object) =>
    call(s, 'post', '/analytics/client', body);
  /** Sends everything queued (a running flush may have started before the last emit). */
  const drain = async () => {
    await transport.flush();
    await transport.flush();
  };
  const sentTo = (s: GuestSession) =>
    sent.filter((x) => x.body.user_id === s.mongoId);
  const eventsOf = (s: GuestSession, name: string) =>
    sentTo(s).flatMap((x) =>
      x.body.events.filter((e) => e.name === name).map((e) => ({ ...x, e })),
    );

  /** Dev sign-ups own most store items: drop them (not cars) so a rim can be bought. */
  const unown = async (s: GuestSession) => {
    const pull: Record<string, unknown> = {};
    for (const item of STORE_ITEMS) {
      if (item.type === AssetType.CAR_SKIN || item.type === AssetType.STICKER)
        continue;
      const field = FIELD_BY_TYPE.get(item.type!);
      if (!field) continue;
      const ids =
        (pull[field.own] as { assetId: { $in: number[] } } | undefined)?.assetId
          .$in ?? [];
      pull[field.own] = { assetId: { $in: [...ids, item.assetId!] } };
    }
    await h.connection
      .collection('player-inventory')
      .updateOne({ userId: new Types.ObjectId(s.mongoId) }, { $pull: pull });
    await h.redis.del(`playerInventoryData:user:mongo:${s.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${s.mongoId}`);
  };
  const guest = async (label: string) => {
    const s = await h.auth(label);
    guests.push(s);
    return s;
  };
  const link = (s: GuestSession) =>
    h.connection.collection('userAuthProviders').insertOne({
      userId: new Types.ObjectId(s.mongoId),
      authType: AuthType.GOOGLE,
      authId: `${RUN}-${s.mongoId}`,
      metaData: {},
      linkedAt: new Date(),
      status: AuthProviderStatus.ACTIVE,
    });

  // ---- match helpers (copied from G01 / M24) ----
  async function openSession(s: GuestSession, reason = 'cold_start') {
    const res = await call(s, 'post', '/play-sessions', { reason });
    expect(res.status).toBeLessThan(300);
    sessions.set(s.mongoId, res.body.data.play_session_id);
  }

  async function ticket(
    s: GuestSession,
    body: Record<string, unknown>,
  ): Promise<Ticket> {
    const res = await call(s, 'post', '/matches/tickets', {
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
    await openSession(a.s);
    await openSession(b.s);
    const fusion = `fs-m25-${Date.now().toString(36)}-${++fusionSeq}`;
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

  /** Every captured body: right endpoint + stream, UTC times, no PII. */
  const expectClean = (s: GuestSession, from: number) => {
    const mine = sentTo(s);
    expect(mine.length).toBeGreaterThan(0);
    for (const { url, body } of mine) {
      const u = new URL(url);
      expect(`${u.origin}${u.pathname}`).toBe(GA4_MP_URL);
      expect(u.searchParams.get('firebase_app_id')).toBe(TEST_STREAM.appId);
      expect(body.user_id).toBe(s.mongoId);
      expect(body.events.length).toBeLessThanOrEqual(25);
      const json = JSON.stringify(body);
      expect(json).not.toContain(TEST_STREAM.secret);
      expect(json).not.toContain('@');
      expect(json).not.toContain(s.playerId);
      for (const e of body.events) {
        expect(Number.isInteger(e.timestamp_micros)).toBe(true);
        expect(e.timestamp_micros).toBeGreaterThanOrEqual(from * 1000);
        expect(e.timestamp_micros).toBeLessThanOrEqual(
          (clock.value.getTime() + 60 * SEC) * 1000,
        );
        for (const k of Object.keys(e.params)) {
          expect(k).not.toMatch(PII_PARAM);
        }
      }
    }
    // The emitted records carry ISO-8601 UTC times ("Z").
    for (const r of records.filter((x) => x.userId === s.mongoId)) {
      expect(r.at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    }
  };

  let P: GuestSession; // reports an instance ID: buys, spends, plays
  let Q: GuestSession; // never reports one: its events are not sent

  beforeAll(async () => {
    process.env.ANALYTICS_SINK = 'ga4';
    process.env.GA4_ANDROID_FIREBASE_APP_ID = TEST_STREAM.appId;
    process.env.GA4_ANDROID_API_SECRET = TEST_STREAM.secret;
    process.env.MONGO_TRANSACTIONS = 'true';
    process.env.IAP_VALIDATOR = 'fake';
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (STORE_DAY.getTime() - Date.now()) / DAY,
    );
    jest
      .spyOn(ThrottlerBehindProxyGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    h = await createE2eHarness();
    transport = h.app.get(Ga4Transport);
    // Fake MP endpoint: capture and answer 204 (nothing leaves the machine).
    (transport as unknown as { http: unknown }).http = (
      url: string,
      body: string,
    ) => {
      sent.push({ url, body: JSON.parse(body) as Mp });
      return Promise.resolve({ status: 204 });
    };
    h.app.get(ServerAnalyticsService).registerSink((r) => {
      records.push({
        name: r.name,
        userId: r.userId,
        at: r.at,
        params: { ...(r.params as Record<string, unknown>) },
      });
    });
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
    const config = h.app.get(RemoteConfigService);
    const realGet = config.get.bind(config);
    // Store config = registry defaults (Souk Catalog on, the live default).
    jest
      .spyOn(config, 'get')
      .mockImplementation(((k: string) =>
        k === 'store'
          ? Promise.resolve(STORE_DEFAULTS)
          : realGet(k as never)) as never);
    settle = h.app.get(MatchSettleService);
    wallet = h.app.get(WalletService);
    P = await guest('pc2_m25-p');
    Q = await guest('pc2_m25-q');
    at(0);
  }, 180_000);

  afterAll(async () => {
    jest.restoreAllMocks();
    for (const [k, v] of [
      ['ANALYTICS_SINK', prev.sink],
      ['GA4_ANDROID_FIREBASE_APP_ID', prev.appId],
      ['GA4_ANDROID_API_SECRET', prev.secret],
      ['MONGO_TRANSACTIONS', prev.tx],
      ['IAP_VALIDATOR', prev.validator],
      ['STORE_TIME_OFFSET_DAYS', prev.storeOffset],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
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
    const users = guests.map((g) => new Types.ObjectId(g.mongoId));
    const bots = await h.connection
      .collection('bot_accounts')
      .find({ createdAt: { $gte: startedAt } })
      .toArray();
    const botUsers = bots.map((b) => b.userId as Types.ObjectId);
    for (const u of botUsers) h.cleanup.trackUser(String(u));
    const db = h.connection;
    await Promise.all([
      db.collection('analytics_users').deleteMany({ userId: { $in: users } }),
      db.collection('matches').deleteMany({ _id: { $in: ids } }),
      db.collection('match_telemetry').deleteMany({ matchId: { $in: ids } }),
      db.collection('anti_cheat_flags').deleteMany({ matchId: { $in: ids } }),
      db.collection('match-history').deleteMany({ _id: { $in: ids } }),
      db
        .collection('wallet_transactions')
        .deleteMany({ userId: { $in: [...users, ...botUsers] } }),
      ...[
        'daily_counters',
        'play_sessions',
        'mission-progress',
        'crew-season-scores',
        'store_orders',
        'store_players',
        'iap_purchases',
      ].map((c) => db.collection(c).deleteMany({ userId: { $in: users } })),
      db
        .collection('bot_accounts')
        .deleteMany({ _id: { $in: bots.map((b) => b._id) } }),
      // Store periods this run opened (future store day), as M17 does.
      db
        .collection('store_slots')
        .deleteMany({ createdAt: { $gte: startedAt } }),
      // Take back this run's purchase counters on the shared item stats.
      ...bought.flatMap((itemCode) => [
        db
          .collection('store_item_stats')
          .updateOne({ itemCode }, { $inc: { purchases: -1 } }),
        db
          .collection('store_item_cycles')
          .findOneAndUpdate(
            { itemCode, purchases: { $gte: 1 } },
            { $inc: { purchases: -1 } },
            { sort: { cycle: -1 } },
          ),
      ]),
    ]).catch(() => undefined);
    await closeHarness(h);
  }, 180_000);

  it('the GA4 sink is on for the test stream only', () => {
    expect(transport.stats()).toMatchObject({ sent: 0, failed: 0 });
    expect((transport as unknown as { enabled: boolean }).enabled).toBe(true);
  });

  it('POST /analytics/client: 401 signed out; 400 bad input; ua_source set once; newest install first', async () => {
    const A = await guest('pc2_m25-a');
    const anon = await request(h.server)
      .post('/analytics/client')
      .send({ app_instance_id: INSTANCE.a, platform: 0 });
    expect(anon.status).toBe(401);

    for (const bad of [
      { app_instance_id: 'short', platform: 0 },
      { app_instance_id: 'has spaces and is long enough', platform: 0 },
      { app_instance_id: INSTANCE.a, platform: 7 },
      { app_instance_id: INSTANCE.a, platform: 0, ua_source: 'referral' },
      { app_instance_id: INSTANCE.a, platform: 0, usd: 9.99 },
      { app_instance_id: INSTANCE.a, platform: 0, device_id: 'x' },
    ]) {
      expect((await report(A, bad)).status).toBe(400);
    }

    const first = await report(A, {
      app_instance_id: INSTANCE.a,
      platform: 0,
      ua_source: 'meta',
    });
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ ua_source: 'meta', ua_source_set: true });

    // A later value never overwrites the install attribution.
    const again = await report(A, {
      app_instance_id: INSTANCE.a,
      platform: 0,
      ua_source: 'organic',
    });
    expect(again.body.data).toEqual({
      ua_source: 'meta',
      ua_source_set: false,
    });
    const plain = await report(A, {
      app_instance_id: INSTANCE.a2,
      platform: 1,
    });
    expect(plain.body.data).toEqual({
      ua_source: 'meta',
      ua_source_set: false,
    });
    // The same instance again moves to the front; no duplicates.
    await report(A, { app_instance_id: INSTANCE.a, platform: 0 });

    const row = await h.connection
      .collection('analytics_users')
      .findOne({ userId: new Types.ObjectId(A.mongoId) });
    expect(row?.uaSource).toBe('meta');
    expect(
      (row?.instances as { appInstanceId: string; platform: number }[]).map(
        (i) => [i.appInstanceId, i.platform],
      ),
    ).toEqual([
      [INSTANCE.a, 0],
      [INSTANCE.a2, 1],
    ]);
  });

  it('a purchase reaches the sink: iap_purchase + currency_earn (RG pack), UTC, no PII', async () => {
    const from = clock.value.getTime();
    await link(P);
    const rep = await report(P, {
      app_instance_id: INSTANCE.p,
      platform: 0,
      ua_source: 'creator_x',
    });
    expect(rep.body.data.ua_source_set).toBe(true);

    const res = await call(P, 'post', '/iap/google/verify', {
      productId: 'rg_999',
      purchaseToken: `fake.rg_999.${RUN}p`,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('granted');
    await drain();

    const [buy] = eventsOf(P, 'iap_purchase');
    expect(buy).toBeDefined();
    expect(buy.body.app_instance_id).toBe(INSTANCE.p);
    expect(buy.body.user_properties).toEqual({
      ua_source: { value: 'creator_x' },
      is_test_account: { value: 'false' },
    });
    expect(buy.e.params).toMatchObject({
      sku: 'rg_999',
      pillar: 'rg_pack',
      rg_granted: 1200,
      store: 'google_play',
    });
    const [earn] = eventsOf(P, 'currency_earn');
    expect(earn.e.params).toMatchObject({
      currency: 'rg',
      source: 'pack',
      amount: 1200,
    });
    expect(earn.e.params).not.toHaveProperty('mode'); // '' is omitted
    expectClean(P, from);
  });

  it('a spend reaches the sink: currency_spend (RC accessory)', async () => {
    const from = clock.value.getTime();
    await unown(P);
    const list = await call(
      P,
      'get',
      '/store/souk/accessories?type=rim&currency=RC&sort=price_asc',
    );
    expect(list.status).toBe(200);
    const pick = (list.body.data.items as Card[])[0];
    expect(pick?.priceRc).toBeGreaterThan(0);
    await wallet.applyCredit({
      userId: P.mongoId,
      currency: WalletCurrency.RC,
      amount: pick.priceRc!,
      source: WalletSource.ADMIN,
      referenceType: 'm25_e2e',
      idempotencyKey: `${RUN}:rc:${P.mongoId}`,
    });
    const quote = await call(P, 'post', '/store/quote', {
      itemCode: pick.itemCode,
      currency: 'RC',
    });
    expect(quote.status).toBe(200);
    const buy = await call(P, 'post', '/store/purchase', {
      itemCode: pick.itemCode,
      currency: 'RC',
      idempotencyKey: `${RUN}-spend`,
      quoteId: quote.body.data.quoteId,
    });
    expect(buy.status).toBe(200);
    bought.push(pick.itemCode);
    await drain();

    const spends = eventsOf(P, 'currency_spend');
    expect(spends).toHaveLength(1);
    expect(spends[0].e.params).toMatchObject({
      currency: 'rc',
      sink: 'accessory',
      item_id: pick.itemCode,
      amount: pick.priceRc,
    });
    expectClean(P, from);
  });

  it('a match reaches the sink: match_end for the Captain with an instance ID; the other is never sent', async () => {
    const from = clock.value.getTime();
    const skippedBefore = transport.stats().noInstanceId;
    const id = await duel(5 * SEC, { s: P, drive: WIN }, { s: Q, drive: LOSE });
    await drain();

    const ends = eventsOf(P, 'match_end');
    expect(ends).toHaveLength(1);
    expect(ends[0].e.params).toMatchObject({
      mode: 'drift_duel',
      room_type: 'matchmaking',
      result: 'win',
      position: 1,
    });
    expect(typeof ends[0].e.params.drift_pts).toBe('number');
    expect(
      records.filter((r) => r.name === 'match_end' && r.userId === Q.mongoId),
    ).toHaveLength(1);
    // Q11: exactly one RC currency_earn for the match per Captain
    // (race_income). Other RC credits the match unlocks (a milestone reward)
    // are separate grants with their own source.
    for (const s of [P, Q]) {
      const rc = records.filter(
        (r) =>
          r.name === 'currency_earn' &&
          r.userId === s.mongoId &&
          r.params.currency === 'rc' &&
          r.params.source === 'race_income' &&
          Date.parse(r.at) >= from,
      );
      expect(rc).toHaveLength(1);
      expect(rc[0].params.amount).toBeGreaterThan(0);
    }
    const [rcSent] = eventsOf(P, 'currency_earn').filter(
      (x) => x.e.params.source === 'race_income',
    );
    expect(rcSent.e.params.balance_after).toBeGreaterThan(0);
    // Q never sent an instance ID: logged only, never posted to GA4.
    expect(sentTo(Q)).toHaveLength(0);
    expect(transport.stats().noInstanceId).toBeGreaterThan(skippedBefore);
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    expectClean(P, from);
  }, 600_000);

  it('EX-026: variant B turns the Souk Catalog off for that Captain only, stable per player', async () => {
    const config = h.app.get(RemoteConfigService);
    const realActive = config.getActive.bind(config);
    abSpy = jest
      .spyOn(config, 'getActive')
      .mockImplementation(((k: string, o?: object) =>
        k === 'ab'
          ? Promise.resolve({ key: 'ab', version: 9_026, payload: AB_EX026 })
          : realActive(k as never, o as never)) as never);
    const softLaunch = h.app.get(AbService).softLaunch();
    const variantOf = (s: GuestSession) =>
      assignUser(AB_EX026, 9_026, s.mongoId, { softLaunch }).experiments[
        'EX-026'
      ]?.variant ?? null;

    let inB: GuestSession | undefined;
    let notB: GuestSession | undefined;
    for (const s of guests) {
      if (variantOf(s) === 'B') inB ??= s;
      else notB ??= s;
    }
    for (let i = 0; i < 30 && !(inB && notB); i++) {
      const s = await guest(`pc2_m25-ab${i}`);
      if (variantOf(s) === 'B') inB ??= s;
      else notB ??= s;
    }
    expect(inB && notB).toBeTruthy();

    const exp = await call(inB!, 'get', '/config/experiments');
    expect(exp.body.data.experiments['EX-026']).toEqual({
      variant: 'B',
      params: { 'store.souk_catalog_enabled': false },
      paused: false,
    });

    for (let i = 0; i < 3; i++) {
      const off = await call(inB!, 'get', '/store/souk/accessories');
      expect(off.status).toBe(200);
      expect(off.body.data).toMatchObject({ enabled: false, items: [] });
      expect(off.body.data.rail.soukCatalog).toBe(false);
      const on = await call(notB!, 'get', '/store/souk/accessories');
      expect(on.status).toBe(200);
      expect(on.body.data.enabled).toBe(true);
      expect(on.body.data.rail.soukCatalog).toBe(true);
    }
    const souk = await call(inB!, 'get', '/store/souk');
    expect(souk.status).toBe(200);
    expect(souk.body.data.rail.soukCatalog).toBe(false);

    // Kill switch (paused) → control for everyone: the tab is back.
    abSpy.mockImplementation(((k: string, o?: object) =>
      k === 'ab'
        ? Promise.resolve({
            key: 'ab',
            version: 9_027,
            payload: {
              experiments: [{ ...AB_EX026.experiments[0], state: 'paused' }],
            },
          })
        : realActive(k as never, o as never)) as never);
    const paused = await call(inB!, 'get', '/store/souk/accessories');
    expect(paused.body.data.enabled).toBe(true);
    abSpy.mockRestore();
    abSpy = null;
  });

  it('utm_source maps to ua_source (unknown = organic), set once', async () => {
    const U = await guest('pc2_m25-utm');
    const first = await report(U, {
      app_instance_id: 'e2e25uuuuuuuuuuuuuuuuuuuuuuuuuuu',
      platform: 0,
      utm_source: 'META',
    });
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ ua_source: 'meta', ua_source_set: true });
    const later = await report(U, {
      app_instance_id: 'e2e25uuuuuuuuuuuuuuuuuuuuuuuuuuu',
      platform: 0,
      utm_source: 'creator_x',
    });
    expect(later.body.data).toEqual({
      ua_source: 'meta',
      ua_source_set: false,
    });
    const V = await guest('pc2_m25-utm2');
    const unknown = await report(V, {
      app_instance_id: 'e2e25vvvvvvvvvvvvvvvvvvvvvvvvvvv',
      platform: 0,
      utm_source: 'google-play',
    });
    expect(unknown.body.data).toEqual({
      ua_source: 'organic',
      ua_source_set: true,
    });
    expect(
      (
        await report(V, {
          app_instance_id: 'e2e25vvvvvvvvvvvvvvvvvvvvvvvvvvv',
          platform: 0,
          utm_source: 'x'.repeat(101),
        })
      ).status,
    ).toBe(400);
    const row = await h.connection
      .collection('analytics_users')
      .findOne({ userId: new Types.ObjectId(U.mongoId) });
    expect(row?.uaSource).toBe('meta');
    // The raw referrer value is never stored.
    expect(JSON.stringify(row)).not.toContain('META');
  });

  it('BF20 (GDD 2026-11-26): ua_source tiktok / snap / google and creator_<code> map to themselves', async () => {
    const cases: [string, string, string][] = [
      ['pc2_m25-utm-tt', 'TikTok', 'tiktok'],
      ['pc2_m25-utm-cr', 'creator_ahmed', 'creator_ahmed'],
    ];
    for (const [name, raw, want] of cases) {
      const G = await guest(name);
      const id = `e2e25${name.slice(-2)}`.padEnd(32, 'w');
      const res = await report(G, {
        app_instance_id: id,
        platform: 0,
        utm_source: raw,
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ ua_source: want, ua_source_set: true });
    }
    const S = await guest('pc2_m25-utm-sn');
    const sent = await report(S, {
      app_instance_id: 'e2e25snsnsnsnsnsnsnsnsnsnsnsnsnsn',
      platform: 0,
      ua_source: 'snap',
    });
    expect(sent.body.data).toEqual({ ua_source: 'snap', ua_source_set: true });
  });

  it('a daily claim sends exactly one RC currency_earn (daily_bonus) and one daily_bonus_claim', async () => {
    // Own reward day (Nischay review #8): a Monday (Day 1 = fixed 150 RC in
    // the registry defaults), so the claim never depends on dev's
    // `daily_reward_weeks.launch_start` or the weekday the run happens on.
    // Riyadh noon of the first Monday at or after T0; no config write.
    const r = new Date(T0.getTime() + 3 * 3_600_000);
    let monday = Date.UTC(
      r.getUTCFullYear(),
      r.getUTCMonth(),
      r.getUTCDate() + ((8 - r.getUTCDay()) % 7),
      9,
    );
    if (monday < T0.getTime()) monday += 7 * 86_400_000;
    const config = h.app.get(RemoteConfigService);
    const get = config.get as unknown as jest.Mock;
    const before = get.getMockImplementation() as (k: string) => unknown;
    get.mockImplementation((k: string) =>
      k === 'daily_reward' ? Promise.resolve(DAILY_REWARD_DEFAULTS) : before(k),
    );
    const prevClock = clock.value;
    clock.value = new Date(monday);
    try {
      const D = await guest('pc2_m25-daily');
      const from = clock.value.getTime();
      const res = await call(D, 'post', '/reward/claim', {});
      expect(res.status).toBe(200);
      const again = await call(D, 'post', '/reward/claim', {});
      expect(again.status).toBeLessThan(500);
      const mine = records.filter(
        (x) => x.userId === D.mongoId && Date.parse(x.at) >= from,
      );
      const rc = mine.filter(
        (x) => x.name === 'currency_earn' && x.params.currency === 'rc',
      );
      const claims = mine.filter((x) => x.name === 'daily_bonus_claim');
      expect(claims).toHaveLength(1);
      expect(rc).toHaveLength(1);
      expect(rc[0].params).toMatchObject({ source: 'daily_bonus' });
      expect(Number(rc[0].params.amount)).toBe(Number(claims[0].params.rc));
      expect(Number(rc[0].params.amount)).toBeGreaterThanOrEqual(
        DAILY_REWARD_DEFAULTS.days.day1.rc,
      );
    } finally {
      clock.value = prevClock;
      get.mockImplementation(before as never);
    }
  });

  it('EV-039: one exposure per experiment; ab_group + is_test_account user properties; purge drops rows and queued events', async () => {
    const E = await guest('pc2_m25-exp');
    await report(E, {
      app_instance_id: 'e2e25eeeeeeeeeeeeeeeeeeeeeeeeeee',
      platform: 0,
    });
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(E.mongoId) },
        { $set: { isTestAccount: true } },
      );
    const exposures = h.app.get(AnalyticsExposureService);
    expect(await exposures.exposeOnce(E.mongoId, 'EX-036', 'B')).toBe(true);
    expect(await exposures.exposeOnce(E.mongoId, 'EX-036', 'B')).toBe(false);
    expect(await exposures.exposeOnce(E.mongoId, 'EX-037', 'C')).toBe(true);
    await drain();

    const sentExp = eventsOf(E, 'experiment_exposure');
    expect(sentExp.map((x) => x.e.params)).toEqual([
      { exp_id: 'EX-036', variant: 'B', exposure_n: 1 },
      { exp_id: 'EX-037', variant: 'C', exposure_n: 1 },
    ]);
    const mine = sentTo(E);
    expect(mine[mine.length - 1].body.user_properties).toMatchObject({
      ab_group: { value: 'EX-036:B,EX-037:C' },
      is_test_account: { value: 'true' },
    });

    // Purge: queued events are dropped, the exposure rows go with the row.
    const analytics = h.app.get(ServerAnalyticsService);
    analytics.emit({
      name: 'level_up',
      userId: E.mongoId,
      params: { level: 2, lxp_total: 200 },
    });
    const before = sentTo(E).length;
    await h.app
      .get(AccountPurgeRegistry)
      .run('analytics', { userId: E.mongoId } as never);
    analytics.emit({
      name: 'level_up',
      userId: E.mongoId,
      params: { level: 3, lxp_total: 300 },
    });
    await drain();
    expect(sentTo(E)).toHaveLength(before);
    expect(transport.stats().droppedPurged).toBeGreaterThanOrEqual(2);
    expect(
      await h.connection
        .collection('analytics_users')
        .countDocuments({ userId: new Types.ObjectId(E.mongoId) }),
    ).toBe(0);
  });
});
