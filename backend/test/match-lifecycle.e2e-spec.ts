/**
 * Match ticket + lifecycle over HTTP against the development Mongo (P1 T13).
 * Real controller, guards, service and repository; auth, remote config,
 * play sessions, roster lookups and BullMQ are stubbed (no Redis).
 * Uses random user ids and deletes their matches afterwards.
 */
import type { E2eTicket, MatchE2eApp } from './utils/match-e2e-app';
import {
  createMatchE2eApp,
  matchClient,
  newFusionSession,
} from './utils/match-e2e-app';

const T0 = new Date('2026-10-19T10:00:00.000Z');
const SEC = 1000;

describe('Match ticket + lifecycle (e2e)', () => {
  let h: MatchE2eApp;

  beforeAll(async () => {
    h = await createMatchE2eApp();
  });

  afterAll(async () => {
    await h?.close();
  });

  beforeEach(() => {
    h.clock.value = T0;
  });

  const at = (ms: number) => {
    h.clock.value = new Date(T0.getTime() + ms);
  };

  const c = () => matchClient(h);
  const call: ReturnType<typeof matchClient>['call'] = (...a) => c().call(...a);
  const ticketBody = (over: Record<string, unknown> = {}) =>
    c().ticketBody(over);
  const ticket = (user: string, over: Record<string, unknown> = {}) =>
    c().ticket(user, over);
  const start = (user: string, t: E2eTicket, aiFill = 0) =>
    c().start(user, t, aiFill);
  const finish = (user: string, t: E2eTicket, exit: 'finished' | 'quit') =>
    c().finish(user, t, exit);

  it('two users on one fusion session → one match, slots 0/1; same request_id → same ticket', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    const fusion = newFusionSession();
    const bodyA = ticketBody({ fusion_session: fusion });
    const ta = (await call('POST', '/matches/tickets', a, bodyA)).body.data;
    const tb = await ticket(b, { fusion_session: fusion });

    expect(tb.claims.match_id).toBe(ta.claims.match_id);
    expect([ta.claims.slot, tb.claims.slot]).toEqual([0, 1]);
    expect(ta.claims).toMatchObject({
      v: 1,
      user_id: a,
      mode: 'drift_duel',
      room_kind: 'auto',
      ranked: true,
      progression: true,
      tick_hz: 20,
      batch_max_ticks: 100,
      observe_hz: 2,
      duration_s: 120,
      windows: [],
      bot_fill_at: T0.getTime() + 30 * SEC,
      config: { snapshot_id: 'cfg_e2e', scoring_v: 1, physics_v: 1 },
    });
    expect(ta.claims.expires_at).toBeGreaterThan(T0.getTime() + 120 * SEC);
    expect(Buffer.from(ta.telemetry_key, 'base64')).toHaveLength(32);

    at(5 * SEC);
    const again = (await call('POST', '/matches/tickets', a, bodyA)).body.data;
    expect(again).toEqual(ta);

    const docs = await h.matches.find({ _id: ta.claims.match_id }).lean();
    expect(docs).toHaveLength(1);
    expect(docs[0].participants.map((p) => p.slot)).toEqual([0, 1]);
  });

  it('third Duel ticket → 409 MATCH_FULL', async () => {
    const fusion = newFusionSession();
    await ticket(h.newUser(), { fusion_session: fusion });
    await ticket(h.newUser(), { fusion_session: fusion });
    const third = await call(
      'POST',
      '/matches/tickets',
      h.newUser(),
      ticketBody({ fusion_session: fusion }),
    );
    expect(third.status).toBe(409);
    expect(third.body.code).toBe('MATCH_FULL');
  });

  it('solo Duel with ai_fill 0 → cancelled, no rewards; the Fusion session is free again', async () => {
    const a = h.newUser();
    const fusion = newFusionSession();
    const ta = await ticket(a, { fusion_session: fusion });
    const res = await start(a, ta, 0);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'cancelled', ends_at: null });

    const result = await call(
      'GET',
      `/matches/${ta.claims.match_id}/result`,
      a,
    );
    expect(result.status).toBe(200);
    expect(result.body.data).toMatchObject({
      status: 'cancelled',
      outcome: null,
      exp: { final: 0 },
      rc: { granted: 0 },
      lxp: { granted: 0 },
      rxp: null,
    });

    const next = await ticket(a, { fusion_session: fusion });
    expect(next.claims.match_id).not.toBe(ta.claims.match_id);
  });

  it('ai_fill before bot_fill_at → 422; after it the roster is filled and the first start wins', async () => {
    const a = h.newUser();
    const ta = await ticket(a);
    at(10 * SEC);
    const early = await start(a, ta, 1);
    expect(early.status).toBe(422);
    expect(early.body.code).toBe('AI_FILL_TOO_EARLY');

    at(30 * SEC);
    const live = await start(a, ta, 1);
    expect(live.status).toBe(200);
    expect(live.body.data).toMatchObject({
      status: 'live',
      started_at: T0.getTime() + 30 * SEC,
      ends_at: T0.getTime() + 150 * SEC,
    });
    expect(live.body.data.roster).toHaveLength(2);
    expect(live.body.data.roster[0]).toMatchObject({ slot: 0 });
    expect(live.body.data.roster[0].ai).toBeUndefined();
    // T16: the AI slot is a leased bot shown at the human's rank (RA #30).
    expect(live.body.data.roster[1]).toMatchObject({
      slot: 1,
      player_id: 'BOT1',
      rank: { rank: 'salik' },
      ai: { profile: 'salik' },
    });

    at(31 * SEC);
    const second = await start(a, ta, 0);
    expect(second.body.data).toEqual(live.body.data);

    const late = await call(
      'POST',
      '/matches/tickets',
      h.newUser(),
      ticketBody({
        fusion_session: (await h.matches.findById(ta.claims.match_id).lean())!
          .fusionSession,
      }),
    );
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('MATCH_STARTED');
  });

  it('custom room → progression false, not ranked, no bot fill', async () => {
    const a = h.newUser();
    const t = await ticket(a, { room_kind: 'custom', room_code: '4821' });
    expect(t.claims).toMatchObject({
      room_kind: 'custom',
      ranked: false,
      progression: false,
      bot_fill_at: null,
    });
    const ai = await start(a, t, 1);
    expect(ai.status).toBe(422);
    expect(ai.body.code).toBe('AI_FILL_NOT_ALLOWED');

    const missingCode = await call(
      'POST',
      '/matches/tickets',
      a,
      ticketBody({ room_kind: 'custom' }),
    );
    expect(missingCode.status).toBe(400);
  });

  it('foreign ticket → 403; expired → 401; missing → 401', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    const ta = await ticket(a);
    const tb = await ticket(b);

    const foreign = await start(b, ta);
    expect(foreign.status).toBe(403);
    expect(foreign.body.code).toBe('TICKET_FOREIGN');

    const wrongMatch = await call(
      'POST',
      `/matches/${tb.claims.match_id}/start`,
      a,
      { ai_fill: 0 },
      ta.ticket,
    );
    expect(wrongMatch.status).toBe(403);

    const missing = await call(
      'POST',
      `/matches/${ta.claims.match_id}/start`,
      a,
      {
        ai_fill: 0,
      },
    );
    expect(missing.status).toBe(401);

    h.clock.value = new Date(ta.claims.expires_at);
    const expired = await start(a, ta);
    expect(expired.status).toBe(401);
    expect(expired.body.code).toBe('TICKET_EXPIRED');
  });

  it('early finished → quit; the deadline marks missing players disconnected and ends the match', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    const fusion = newFusionSession();
    const ta = await ticket(a, { fusion_session: fusion });
    const tb = await ticket(b, { fusion_session: fusion });
    expect((await start(a, ta)).body.data.status).toBe('live');

    // BF49 (TC-830): B is still racing (telemetry 5 s ago); a rival silent for
    // RIVAL_SILENT_MS has dropped instead, and A's early finish is not a quit.
    await h.matches.updateOne(
      { _id: ta.claims.match_id, 'participants.ticketId': tb.claims.ticket_id },
      { $max: { 'participants.$.lastSeenAt': new Date(T0.getTime() + 55 * SEC) } },
    );
    at(60 * SEC);
    const quit = await finish(a, ta, 'finished');
    expect(quit.status).toBe(202);
    expect(quit.body.data).toEqual({
      match_id: ta.claims.match_id,
      status: 'pending',
      exit: 'quit',
    });
    expect((await finish(a, ta, 'finished')).body.data.exit).toBe('quit');

    at(170 * SEC);
    await h.service.processDeadline(ta.claims.match_id);
    expect((await h.matches.findById(ta.claims.match_id).lean())!.status).toBe(
      'live',
    );

    at(181 * SEC);
    await h.service.processDeadline(ta.claims.match_id);
    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    expect(doc.status).toBe('ended');
    expect(doc.fusionKey).toBeUndefined();
    expect(doc.participants.map((p) => [p.slot, p.exit])).toEqual([
      [0, 'quit'],
      [1, 'disconnected'],
    ]);
    const late = await finish(b, tb, 'finished');
    expect(late.body.data.exit).toBe('disconnected');
  });

  it('the rival quit: an early finished stays finished (the match is over), a bot keeps racing', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    const fusion = newFusionSession();
    const ta = await ticket(a, { fusion_session: fusion });
    const tb = await ticket(b, { fusion_session: fusion });
    await start(a, ta);
    at(40 * SEC);
    expect((await finish(b, tb, 'quit')).body.data.exit).toBe('quit');
    at(45 * SEC);
    expect((await finish(a, ta, 'finished')).body.data.exit).toBe('finished');

    const c = h.newUser();
    at(10 * 60 * SEC);
    const tc = await ticket(c);
    at(10 * 60 * SEC + 30 * SEC);
    expect((await start(c, tc, 1)).body.data.status).toBe('live');
    at(10 * 60 * SEC + 60 * SEC);
    expect((await finish(c, tc, 'finished')).body.data.exit).toBe('quit');
  });

  it('both finish at the end → finished and the match ends', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    const fusion = newFusionSession();
    const ta = await ticket(a, { fusion_session: fusion });
    const tb = await ticket(b, { fusion_session: fusion });
    await start(b, tb);
    at(119 * SEC);
    expect((await finish(a, ta, 'finished')).body.data.exit).toBe('finished');
    expect((await h.matches.findById(ta.claims.match_id).lean())!.status).toBe(
      'live',
    );
    at(121 * SEC);
    expect((await finish(b, tb, 'finished')).body.data.exit).toBe('finished');
    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    expect(doc.status).toBe('ended');
    const result = await call(
      'GET',
      `/matches/${ta.claims.match_id}/result`,
      a,
    );
    expect(result.body.data).toMatchObject({
      status: 'pending',
      exit: 'finished',
    });
    expect(result.body.data.standings).toHaveLength(2);
  });

  it('rejoin within 90 s → same ticket + resume tick; later → 410 and disconnected', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    const fusion = newFusionSession();
    const ta = await ticket(a, { fusion_session: fusion });
    const tb = await ticket(b, { fusion_session: fusion });
    await start(a, ta);

    at(60 * SEC);
    const back = await call(
      'POST',
      `/matches/${ta.claims.match_id}/rejoin`,
      a,
      undefined,
      ta.ticket,
    );
    expect(back.status).toBe(200);
    expect(back.body.data).toMatchObject({
      ticket: ta.ticket,
      telemetry_key: ta.telemetry_key,
      status: 'live',
      resume_tick: 1200,
      // BF22: what a relaunched app needs to find the race again
      fusion_session: fusion,
      started_at: T0.getTime(),
      ends_at: T0.getTime() + 120 * SEC,
      cuts: [],
      server_time: T0.getTime() + 60 * SEC,
    });

    at(100 * SEC);
    const gone = await call(
      'POST',
      `/matches/${tb.claims.match_id}/rejoin`,
      b,
      undefined,
      tb.ticket,
    );
    expect(gone.status).toBe(410);
    expect(gone.body.code).toBe('REJOIN_WINDOW_CLOSED');
    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    expect(doc.participants.find((p) => p.slot === 1)!.exit).toBe(
      'disconnected',
    );
    expect(doc.participants.find((p) => p.slot === 0)!.rejoins).toHaveLength(1);
  });

  it('BF22: the 90 s window is [last seen, +90 s): 89.999 s rejoins, 90 s is refused; a rejoin restarts it', async () => {
    const [a, b] = [h.newUser(), h.newUser()];
    const fusion = newFusionSession();
    const ta = await ticket(a, { fusion_session: fusion });
    const tb = await ticket(b, { fusion_session: fusion });
    await start(a, ta);
    const rejoin = (user: string, t: E2eTicket) =>
      call(
        'POST',
        `/matches/${t.claims.match_id}/rejoin`,
        user,
        undefined,
        t.ticket,
      );

    at(90 * SEC - 1);
    expect((await rejoin(a, ta)).status).toBe(200);
    at(90 * SEC);
    const gone = await rejoin(b, tb);
    expect(gone.status).toBe(410);
    expect(gone.body.code).toBe('REJOIN_WINDOW_CLOSED');

    // A's rejoin at 89.999 s is its new "last seen": 89.998 s after it (and
    // 179.998 s after the start, before the deadline at 180 s) it is still in.
    at(2 * (90 * SEC - 1));
    const again = await rejoin(a, ta);
    expect(again.status).toBe(200);
    expect(again.body.data.resume_tick).toBe(2400); // clamped to the match end
    const doc = (await h.matches.findById(ta.claims.match_id).lean())!;
    const pa = doc.participants.find((p) => p.slot === 0)!;
    expect(pa.exit).toBeNull();
    expect(pa.rejoins).toHaveLength(2);
    expect(doc.participants.find((p) => p.slot === 1)!.exit).toBe(
      'disconnected',
    );
  });

  it('leaving an open lobby frees the slot; Training is live at once and finish ends it', async () => {
    const [a, b, c] = [h.newUser(), h.newUser(), h.newUser()];
    const fusion = newFusionSession();
    const ta = await ticket(a, { fusion_session: fusion });
    const tb = await ticket(b, { fusion_session: fusion });
    expect((await finish(b, tb, 'quit')).body.data.exit).toBe('quit');
    const tc = await ticket(c, { fusion_session: fusion });
    expect(tc.claims.slot).toBe(1);
    expect(tc.claims.match_id).toBe(ta.claims.match_id);
    expect((await start(b, tb)).status).toBe(403);

    const solo = await ticket(a, {
      mode: 'training',
      room_kind: 'solo',
      fusion_session: undefined,
    });
    expect(solo.claims).toMatchObject({
      mode: 'training',
      ranked: false,
      progression: true,
      duration_s: null,
      observe_hz: 0,
      bot_fill_at: null,
    });
    const doc = (await h.matches.findById(solo.claims.match_id).lean())!;
    expect(doc.status).toBe('live');
    await finish(a, solo, 'finished');
    expect(
      (await h.matches.findById(solo.claims.match_id).lean())!.status,
    ).toBe('ended');
  });

  it('rejects contract violations with 400 and a mode/room mismatch with 409', async () => {
    const a = h.newUser();
    const extra = await call('POST', '/matches/tickets', a, {
      ...ticketBody(),
      xp: 100,
    });
    expect(extra.status).toBe(400);
    const trainingAuto = await call(
      'POST',
      '/matches/tickets',
      a,
      ticketBody({ mode: 'training' }),
    );
    expect(trainingAuto.status).toBe(400);

    const fusion = newFusionSession();
    await ticket(a, { fusion_session: fusion });
    const mismatch = await call(
      'POST',
      '/matches/tickets',
      h.newUser(),
      ticketBody({ fusion_session: fusion, mode: 'elimination' }),
    );
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.code).toBe('MATCH_MISMATCH');
  });
});
