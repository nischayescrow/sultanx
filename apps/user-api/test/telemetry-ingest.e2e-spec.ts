/**
 * Telemetry ingest over HTTP against the development Mongo (P1 T14): JCS +
 * HMAC signatures, hash chain, seq/tick continuity, time bounds, 64 KB limit,
 * gzip and the per-user throttle. Real match + telemetry controllers and
 * repositories; auth, config and Redis are stubbed. Cleans up its rows.
 */
import { gzipSync } from 'node:zlib';
import { RedisService } from '../src/modules/redis/redis.service';
import { TelemetryController } from '../src/modules/telemetry/telemetry.controller';
import { TelemetryService } from '../src/modules/telemetry/telemetry.service';
import { TelemetryGzipHook } from '../src/modules/telemetry/telemetry-gzip.hook';
import { MatchTelemetryRepository } from '../src/modules/telemetry/repositories/match-telemetry.repository';
import {
  MatchTelemetry,
  MatchTelemetrySchema,
} from '../src/modules/telemetry/schemas/match-telemetry.schema';
import { SampleFlag } from '../src/modules/scoring/scoring.types';
import type { E2eTicket, MatchE2eApp } from './utils/match-e2e-app';
import {
  createMatchE2eApp,
  matchClient,
  newFusionSession,
} from './utils/match-e2e-app';
import {
  batchHash,
  batches,
  drive,
  sign,
} from './utils/telemetry-fixture.builder';

const T0 = new Date('2026-10-19T12:00:00.000Z');
const SEC = 1000;

describe('Telemetry ingest (e2e)', () => {
  let h: MatchE2eApp;
  let client: ReturnType<typeof matchClient>;
  const limiter = { on: false, counts: new Map<string, number>() };

  beforeAll(async () => {
    h = await createMatchE2eApp({
      controllers: [TelemetryController],
      providers: [
        TelemetryService,
        TelemetryGzipHook,
        MatchTelemetryRepository,
        {
          provide: RedisService,
          useValue: {
            checkRateLimit: async (key: string, limit: number) => {
              const n = (limiter.counts.get(key) ?? 0) + 1;
              limiter.counts.set(key, n);
              return !limiter.on || n <= limit;
            },
          },
        },
      ],
      models: [{ name: MatchTelemetry.name, schema: MatchTelemetrySchema }],
    });
    client = matchClient(h);
  });

  afterAll(async () => {
    await h?.close();
  });

  beforeEach(() => {
    h.clock.value = T0;
    limiter.on = false;
    limiter.counts.clear();
  });

  const at = (ms: number) => {
    h.clock.value = new Date(T0.getTime() + ms);
  };

  /** A live Duel with two players; returns both tickets. */
  async function liveDuel(): Promise<{
    a: string;
    b: string;
    ta: E2eTicket;
    tb: E2eTicket;
  }> {
    const [a, b] = [h.newUser(), h.newUser()];
    const fusion = newFusionSession();
    const ta = await client.ticket(a, { fusion_session: fusion });
    const tb = await client.ticket(b, { fusion_session: fusion });
    const started = await client.start(a, ta);
    expect(started.body.data.status).toBe('live');
    return { a, b, ta, tb };
  }

  const drift = (ticks: number) => drive([{ ticks, kmh: 150, deg: 75 }]);

  it('accepts a signed batch: 200 ack, stored with hash and a 30-day TTL', async () => {
    const { a, ta } = await liveDuel();
    at(10 * SEC);
    const [b0] = batches(ta, drift(100));
    const res = await client.telemetry(a, ta, b0);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      accepted: true,
      duplicate: false,
      next_seq: 1,
      server_time: T0.getTime() + 10 * SEC,
    });
    const rows = await h.conn
      .model(MatchTelemetry.name)
      .find({ matchId: ta.claims.match_id })
      .lean<any[]>();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      slot: 0,
      seq: 0,
      tickStart: 0,
      tickCount: 100,
    });
    expect(rows[0].hash).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[0].expireAt.getTime()).toBe(
      T0.getTime() + 10 * SEC + 30 * 24 * 3600 * SEC,
    );
  });

  it('same seq twice → 200 duplicate; different content at that seq → 409 + flag', async () => {
    const { a, ta } = await liveDuel();
    at(10 * SEC);
    const [b0] = batches(ta, drift(100));
    await client.telemetry(a, ta, b0);
    const again = await client.telemetry(a, ta, b0);
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({
      accepted: true,
      duplicate: true,
      next_seq: 1,
    });

    const [other] = batches(ta, drive([{ ticks: 100, kmh: 90, deg: 45 }]));
    const conflict = await client.telemetry(a, ta, other);
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('SEQ_CONFLICT');
  });

  it('seq gap → 409 with next_seq; broken chain → 409 + flag', async () => {
    const { a, ta } = await liveDuel();
    at(20 * SEC);
    const chain = batches(ta, drift(300));
    expect((await client.telemetry(a, ta, chain[0])).status).toBe(200);
    const gap = await client.telemetry(a, ta, chain[2]);
    expect(gap.status).toBe(409);
    expect(gap.body).toMatchObject({ code: 'SEQ_GAP', next_seq: 1 });

    const broken = sign(
      { ...chain[1], prev_hash: 'f'.repeat(64) },
      ta.telemetry_key,
    );
    const res = await client.telemetry(a, ta, broken);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CHAIN_BROKEN');
    expect((await client.telemetry(a, ta, chain[1])).status).toBe(200);
  });

  it('bad signature → 401 and a flag on the participant', async () => {
    const { a, ta } = await liveDuel();
    at(10 * SEC);
    const [b0] = batches(ta, drift(100));
    const tampered = {
      ...b0,
      samples: { ...b0.samples, vx: b0.samples.vx.map((v: number) => v * 2) },
    };
    const res = await client.telemetry(a, ta, tampered);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('BAD_SIGNATURE');
    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    expect(doc.participants[0].ingestFlags.map((f) => f.reason)).toEqual([
      'bad_signature',
    ]);
  });

  it('ticks from the future → 422 + flag; beyond the match length → 422', async () => {
    const { a, ta } = await liveDuel();
    const chain = batches(ta, drift(2401)); // 24 × 100 ticks + 1 past the end
    at(5 * SEC); // server allows ticks up to 5 s × 20 + 40 = 140
    expect((await client.telemetry(a, ta, chain[0])).status).toBe(200);
    const future = await client.telemetry(a, ta, chain[1]);
    expect(future.status).toBe(422);
    expect(future.body.code).toBe('TICKS_FROM_FUTURE');
    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    expect(doc.participants[0].ingestFlags.map((f) => f.reason)).toEqual([
      'time_dilation',
    ]);

    at(9 * SEC);
    expect((await client.telemetry(a, ta, chain[1])).status).toBe(200);
    at(130 * SEC);
    for (const batch of chain.slice(2, 24)) {
      expect((await client.telemetry(a, ta, batch)).status).toBe(200);
    }
    const over = await client.telemetry(a, ta, chain[24]);
    expect(over.status).toBe(422);
    expect(over.body.code).toBe('TICKS_OUT_OF_RANGE');
  });

  it('65 KB body → 413; before start → 409; after the deadline → 410', async () => {
    const { a, ta } = await liveDuel();
    at(10 * SEC);
    const [b0] = batches(ta, drift(100));
    const big = JSON.stringify({ ...b0, pad: 'x'.repeat(65 * 1024) });
    const tooBig = await client.telemetry(a, ta, big);
    expect(tooBig.status).toBe(413);

    const fusion = newFusionSession();
    const open = await client.ticket(h.newUser(), { fusion_session: fusion });
    const [o0] = batches(open, drift(10));
    const early = await client.telemetry(open.claims.user_id, open, o0);
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('MATCH_NOT_STARTED');

    at(10 * SEC + 180 * SEC); // started at T0: end 120 s + 60 s deadline
    const late = await client.telemetry(a, ta, b0);
    expect(late.status).toBe(410);
    expect(late.body.code).toBe('MATCH_CLOSED');
  });

  it('a tick gap is accepted only across a rejoin; the gap loads as INACTIVE', async () => {
    const { a, ta } = await liveDuel();
    const all = drift(400);
    at(10 * SEC);
    const first = batches(ta, all).slice(0, 2); // ticks 0–199
    for (const batch of first) await client.telemetry(a, ta, batch);

    // Skip ticks 200–299 without a rejoin → 409.
    const skipped = batches(ta, drift(100), {
      tickStart: 300,
      firstSeq: 2,
      prevHash: batchHash(first[1]),
    });
    at(20 * SEC);
    const gap = await client.telemetry(a, ta, skipped[0]);
    expect(gap.status).toBe(409);
    expect(gap.body).toMatchObject({
      code: 'TICK_DISCONTINUITY',
      next_tick: 200,
    });

    at(30 * SEC);
    const back = await client.call(
      'POST',
      `/matches/${ta.claims.match_id}/rejoin`,
      a,
      undefined,
      ta.ticket,
    );
    expect(back.body.data.resume_tick).toBe(600);
    at(35 * SEC);
    const resumed = batches(ta, drift(100), {
      tickStart: 600,
      firstSeq: 2,
      prevHash: batchHash(first[1]),
    });
    expect((await client.telemetry(a, ta, resumed[0])).status).toBe(200);

    const service = h.app.get(TelemetryService);
    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    const timeline = await service.loadSamples(doc._id, 0);
    expect(timeline.tick_start).toBe(0);
    expect(timeline.samples.fl).toHaveLength(700);
    expect(timeline.samples.fl[250]).toBe(SampleFlag.INACTIVE);
    expect(timeline.samples.fl[650]).toBe(0);
    const window = await service.loadSamples(doc._id, 0, {
      from: 150,
      to: 250,
    });
    expect(window.tick_start).toBe(150);
    expect(window.samples.px).toHaveLength(50); // ticks 150–199 hold data
  });

  it('BF22: a pre-drop batch landing after the rejoin still opens the gap; a relaunched app continues from GET telemetry/head', async () => {
    const { a, ta } = await liveDuel();
    const hud = (i: number) => ({ hud: { points_total: 100 * (i + 1) } });
    const before = batches(ta, drift(200), { extra: hud }); // ticks 0–199
    at(5 * SEC);
    expect((await client.telemetry(a, ta, before[0])).status).toBe(200);

    // The drop: batch 1 (ticks 100–199) is still queued when the rejoin answers.
    at(30 * SEC);
    const back = await client.call(
      'POST',
      `/matches/${ta.claims.match_id}/rejoin`,
      a,
      undefined,
      ta.ticket,
    );
    expect(back.body.data.resume_tick).toBe(600);
    at(31 * SEC);
    expect((await client.telemetry(a, ta, before[1])).status).toBe(200);

    // The app was killed meanwhile: the relaunch reads the chain head ...
    const head = await client.call(
      'GET',
      `/matches/${ta.claims.match_id}/telemetry/head`,
      a,
      undefined,
      ta.ticket,
    );
    expect(head.status).toBe(200);
    expect(head.body.data).toMatchObject({
      next_seq: 2,
      prev_hash: batchHash(before[1]),
      next_tick: 200,
      points_total: 200,
      server_time: T0.getTime() + 31 * SEC,
    });
    // ... and resumes at the rejoin tick: accepted although batch 1 arrived
    // after the rejoin (the gap 200–599 holds the rejoin tick 600).
    at(35 * SEC);
    const resumed = batches(ta, drift(100), {
      tickStart: back.body.data.resume_tick,
      firstSeq: head.body.data.next_seq,
      prevHash: head.body.data.prev_hash,
      extra: () => ({ hud: { points_total: head.body.data.points_total } }),
    });
    expect((await client.telemetry(a, ta, resumed[0])).status).toBe(200);

    // A second gap with no rejoin inside it is still refused.
    at(45 * SEC);
    const skipped = batches(ta, drift(100), {
      tickStart: 800,
      firstSeq: 3,
      prevHash: batchHash(resumed[0]),
    });
    const gap = await client.telemetry(a, ta, skipped[0]);
    expect(gap.status).toBe(409);
    expect(gap.body).toMatchObject({
      code: 'TICK_DISCONTINUITY',
      next_tick: 700,
    });

    // The head read neither rejoins nor counts as a sign of life.
    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    const pa = doc.participants.find((p) => p.slot === ta.claims.slot)!;
    expect(pa.rejoins).toHaveLength(1);
    expect(pa.lastSeenAt.getTime()).toBe(T0.getTime() + 35 * SEC);
  });

  it('accepts a gzip body; the per-user throttle answers 429 above 5/s', async () => {
    const { a, ta } = await liveDuel();
    at(30 * SEC);
    const chain = batches(ta, drift(600));
    const zipped = await client.telemetry(
      a,
      ta,
      gzipSync(JSON.stringify(chain[0])),
      {
        'content-encoding': 'gzip',
      },
    );
    expect(zipped.status).toBe(200);
    expect(zipped.body.data.next_seq).toBe(1);

    limiter.on = true;
    const codes: number[] = [];
    for (const batch of chain.slice(1)) {
      codes.push((await client.telemetry(a, ta, batch)).status);
    }
    expect(codes).toEqual([200, 200, 200, 200, 429]);
  });

  it('a batch for another slot or ticket → 403', async () => {
    const { a, ta, tb } = await liveDuel();
    at(10 * SEC);
    const [b0] = batches(tb, drift(100));
    const res = await client.telemetry(a, ta, sign(b0, ta.telemetry_key));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('BATCH_FOREIGN');
  });
});
