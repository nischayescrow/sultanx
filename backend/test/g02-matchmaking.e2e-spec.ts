/**
 * G02 Auto Room queue over HTTP against the development Mongo: the real
 * matchmaking + match controllers, services and repositories on the lean
 * match app (`x-test-user` auth). Remote config, mode gate, rank lookups,
 * Redis locks and the socket are stubbed. Covers Room R1/R3/R27–R32,
 * Lobby Config R1/R4, GMS R18/R30/R37. Random user ids; their queue rows
 * and matches are deleted afterwards.
 */
import {
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { LOBBY_DEFAULTS } from '../src/modules/config/keys/lobby.schema';
import type { LobbyConfig } from '../src/modules/config/keys/lobby.schema';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { ModeGateService } from '../src/modules/config/mode-gate.service';
import { MatchmakingController } from '../src/modules/matchmaking/matchmaking.controller';
import { MatchmakingService } from '../src/modules/matchmaking/matchmaking.service';
import { MatchmakingEntryRepository } from '../src/modules/matchmaking/repositories/matchmaking-entry.repository';
import {
  MatchmakingEntry,
  MatchmakingEntrySchema,
} from '../src/modules/matchmaking/schemas/matchmaking-entry.schema';
import { PlayerRankStateService } from '../src/modules/player-rank-state/player-rank-state.service';
import { RankConfigService } from '../src/modules/rank-config/rank-config.service';
import { DEFAULT_RANK_LADDER } from '../src/modules/rank-config/defaults/default-rank-config';
import { RedisService } from '../src/modules/redis/redis.service';
import { SocketService } from '../src/modules/socket/socket.service';
import { UserService } from '../src/modules/user/user.service';
import { PlayerRankNo } from '../src/modules/user/schemas/user.schema';
import type { E2eTicket, MatchE2eApp } from './utils/match-e2e-app';
import {
  createMatchE2eApp,
  matchClient,
  newFusionSession,
} from './utils/match-e2e-app';

const SEC = 1000;
/**
 * Now, on a whole second: a queue row lives 60 min from the test clock and the
 * database deletes older ones on the real clock (`expireAt_ttl`), so with a
 * fixed date the rows vanished in the middle of a case.
 */
const T0 = new Date(Math.floor(Date.now() / SEC) * SEC);

describe('G02 matchmaking queue (e2e)', () => {
  let h: MatchE2eApp;
  let lobby: LobbyConfig;
  let blocked: { code: string; status: number } | null = null;
  const rankStates = new Map<string, { rank: number; subTier: number; rankXp: number }>();
  const pushes: { userId: string; payload: any }[] = [];

  beforeAll(async () => {
    h = await createMatchE2eApp({
      controllers: [MatchmakingController],
      models: [{ name: MatchmakingEntry.name, schema: MatchmakingEntrySchema }],
      providers: [
        MatchmakingService,
        MatchmakingEntryRepository,
        {
          provide: RemoteConfigService,
          useValue: { get: async (key: string) => (key === 'lobby' ? lobby : null) },
        },
        {
          provide: RankConfigService,
          useValue: { getActive: async () => ({ ladder: DEFAULT_RANK_LADDER }) },
        },
        {
          provide: PlayerRankStateService,
          useValue: {
            findByUserAndSeason: async (id: string) => rankStates.get(id) ?? null,
          },
        },
        {
          provide: UserService,
          useValue: { findLeanById: async () => ({ level: 7 }) },
        },
        {
          provide: SocketService,
          useValue: {
            emitToUser: (userId: string, _e: string, payload: unknown) =>
              pushes.push({ userId, payload }),
          },
        },
        {
          provide: RedisService,
          useValue: { tryLock: async () => true, unlock: async () => true },
        },
      ],
    });
    // The lean app's mode gate stub: refuse while `blocked` is set.
    const gate = h.app.get(ModeGateService);
    gate.assertCanStart = async () => {
      if (!blocked) return;
      const body = { statusCode: blocked.status, code: blocked.code, message: 'off' };
      throw blocked.status === 503
        ? new ServiceUnavailableException(body)
        : new ConflictException(body);
    };
  });

  afterAll(async () => {
    const entries = h.conn.model(MatchmakingEntry.name);
    await entries.deleteMany({ userId: { $in: h.users } });
    // Queue-formed matches without tickets have no participants yet.
    await h.matches.deleteMany({ 'queue.reserved': { $in: h.users.map(String) } });
    await h?.close();
  });

  beforeEach(async () => {
    h.clock.value = T0;
    blocked = null;
    lobby = structuredClone(LOBBY_DEFAULTS);
    pushes.length = 0;
    // Each case starts with an empty queue for its own users.
    await h.conn
      .model(MatchmakingEntry.name)
      .deleteMany({ userId: { $in: h.users } });
  });

  const at = (ms: number) => {
    h.clock.value = new Date(T0.getTime() + ms);
  };
  const c = () => matchClient(h);
  const svc = () => h.app.get(MatchmakingService);

  async function req(method: 'GET' | 'POST' | 'DELETE', user: string, payload?: object) {
    const res = await h.app.inject({
      method,
      url: '/matchmaking/queue',
      payload,
      headers: { 'x-test-user': user },
    });
    return { status: res.statusCode, body: res.json() };
  }
  const queue = (user: string, mode = 'drift_duel', car?: string) =>
    req('POST', user, { mode, ...(car ? { car } : {}) });
  const poll = (user: string) => req('GET', user);
  const leave = (user: string) => req('DELETE', user);

  async function ticketFor(user: string, view: any, mode = 'drift_duel'): Promise<E2eTicket> {
    return c().ticket(user, {
      mode,
      room_kind: 'auto',
      fusion_session: view.match.fusion_session,
    });
  }

  it('pairs two Captains at once: rival found → tickets → start (no bots)', async () => {
    const a = h.newUser();
    const b = h.newUser();
    const qa = await queue(a, 'drift_duel', 'CAR-001');
    expect(qa.status).toBe(200);
    expect(qa.body.data).toMatchObject({ state: 'searching', mode: 'drift_duel', match: null, fill: { in: 1, of: 2 } });
    expect(qa.body.data.queued_at).toBe(T0.getTime());

    at(5 * SEC);
    const qb = await queue(b, 'drift_duel', 'CAR-002');
    expect(qb.body.data.state).toBe('matched');
    const va = (await poll(a)).body.data;
    expect(va.state).toBe('matched');
    expect(va.match.fusion_session).toBe(qb.body.data.match.fusion_session);
    expect(va.match.ai_fill).toBe(0);
    expect(va.match.players.map((p: any) => [p.car, p.you, p.level])).toEqual([
      ['CAR-001', true, 7],
      ['CAR-002', false, 7],
    ]);
    expect(pushes.map((p) => p.userId).sort()).toEqual([a, b].sort());

    const ta = await ticketFor(a, va);
    const tb = await ticketFor(b, qb.body.data);
    expect(ta.claims.match_id).toBe(tb.claims.match_id);
    expect(ta.claims.ranked).toBe(true);
    const started = await c().start(a, ta, 0);
    expect(started.body.data.status).toBe('live');
    expect(started.body.data.roster).toHaveLength(2);
    // The search is over for both.
    expect((await poll(a)).body.data.state).toBe('idle');
    expect((await poll(b)).body.data.state).toBe('idle');
  });

  it('never times out; bots fill after the per-mode wait (30 s default)', async () => {
    const a = h.newUser();
    await queue(a);
    for (const t of [10, 20, 29]) {
      at(t * SEC);
      expect((await poll(a)).body.data.state).toBe('searching');
    }
    at(30 * SEC);
    const v = (await poll(a)).body.data;
    expect(v.state).toBe('matched');
    expect(v.match.ai_fill).toBe(1);
    expect(v.match.players).toHaveLength(2);
    // The bot looks like a Captain: name, rank and level of the human.
    expect(v.match.players[1]).toMatchObject({ you: false, car: null, level: 7 });
    expect(v.match.players[1].display_name).toMatch(/^Player#/);
    expect(v.match.players[1].rank).toEqual(v.match.players[0].rank);

    const t = await ticketFor(a, v);
    // the master's count can lag its AI spawn: the queue's leased bots win
    const started = await c().start(a, t, 0);
    expect(started.body.data.status).toBe('live');
    expect(started.body.data.roster[1].ai).toBeDefined();
  });

  it('BF8: each bot shows its own shop-style plate, the same on the versus and in the start roster (Number Plate #30); Lobby Config #29 timings', async () => {
    const a = h.newUser();
    const idle = (await poll(a)).body.data;
    expect(idle.timings).toEqual({ poll_s: 2, silent_s: 15, search_stopped_s: 15 });
    await queue(a, 'elimination');
    at(31 * SEC);
    // Elimination: 1 Captain + 4 bots after the wait
    let v = (await poll(a)).body.data;
    for (let t = 32; v.state !== 'matched' && t < 200; t += 10) {
      at(t * SEC);
      v = (await poll(a)).body.data;
    }
    expect(v.state).toBe('matched');
    expect(v.timings).toEqual({ poll_s: 2, silent_s: 15, search_stopped_s: 15 });
    const bots = v.match.players.filter((p: any) => !p.you);
    expect(bots.length).toBe(v.match.ai_fill);
    expect(v.match.players.find((p: any) => p.you).plate).toBeNull();
    const plates = bots.map((b: any) => b.plate);
    for (const p of plates) {
      expect(['UAE', 'KSA', 'KWT', 'QAT', 'BHR', 'OMN']).toContain(p.country);
      expect(p.code).toMatch(/^[A-Z]$/);
      expect(p.number).toMatch(/^[1-9]\d{4}$/);
    }
    expect(new Set(plates.map((p: any) => `${p.country} ${p.code} ${p.number}`)).size).toBe(plates.length);
    // fixed for the match: the next poll and the start roster carry the same plates
    expect((await poll(a)).body.data.match.players.filter((p: any) => !p.you).map((b: any) => b.plate)).toEqual(plates);
    const t = await ticketFor(a, v, 'elimination');
    const started = await c().start(a, t, 0);
    expect(started.body.data.status).toBe('live');
    const rosterBots = started.body.data.roster.filter((r: any) => r.ai);
    expect(rosterBots.map((r: any) => r.plate)).toEqual(plates);
    expect(started.body.data.roster.find((r: any) => !r.ai).plate).toBeUndefined();
  });

  it('BF8: the queue timings come from the matchmaking config key (Lobby Config #29)', async () => {
    const cfg = h.app.get(RemoteConfigService) as unknown as { get: (key: string) => Promise<unknown> };
    const orig = cfg.get;
    cfg.get = async (key: string) =>
      key === 'matchmaking'
        ? { poll_s: 3, silent_s: 20, forming_grace_s: 60, start_window_s: 300, search_stopped_s: 18 }
        : orig(key);
    try {
      const a = h.newUser();
      await queue(a);
      at(17 * SEC);
      // silent 20 s: a search last seen 17 s ago is still searching
      const v = (await poll(a)).body.data;
      expect(v.state).toBe('searching');
      expect(v.timings).toEqual({ poll_s: 3, silent_s: 20, search_stopped_s: 18 });
    } finally {
      cfg.get = orig;
    }
  });

  it('uses the Lobby Config bot-fill wait per mode', async () => {
    lobby.modes.drift_duel.bot_fill_wait_s = 5;
    const a = h.newUser();
    await queue(a);
    at(4 * SEC);
    expect((await poll(a)).body.data.state).toBe('searching');
    at(5 * SEC);
    expect((await poll(a)).body.data.state).toBe('matched');
    await leave(a);
  });

  it('keeps Captains outside the MMR band apart (ladder points)', async () => {
    lobby.modes.drift_duel.mmr_band = 500;
    const a = h.newUser();
    const b = h.newUser();
    rankStates.set(a, { rank: PlayerRankNo.SALIK, subTier: 0, rankXp: 50 }); // 50
    rankStates.set(b, { rank: PlayerRankNo.FURSAN, subTier: 1, rankXp: 0 }); // 1,700
    await queue(a);
    at(2 * SEC);
    expect((await queue(b)).body.data.state).toBe('searching');
    const rows = await h.conn
      .model(MatchmakingEntry.name)
      .find({ userId: { $in: [a, b].map((id) => new Types.ObjectId(id)) } })
      .lean<{ mmr: number }[]>();
    expect(rows.map((r) => r.mmr).sort((x, y) => x - y)).toEqual([50, 1_700]);
    // Within the band they pair at once (BF26: the band never passes the
    // cap, default ±400, so raise both).
    lobby.modes.drift_duel.mmr_band = 2_000;
    lobby.modes.drift_duel.mmr_band_cap = 2_000;
    expect((await poll(a)).body.data.state).toBe('matched');
    await leave(a);
  });

  it('new-player pool: first N ranked matches meet only pool Captains', async () => {
    lobby.modes.drift_duel.new_player_pool_matches = 1;
    // A veteran with one started ranked match (bot-filled).
    const vet = h.newUser();
    await queue(vet);
    at(30 * SEC);
    const vv = (await poll(vet)).body.data;
    await c().start(vet, await ticketFor(vet, vv), 1);

    at(40 * SEC);
    const rookie = h.newUser();
    const r = (await queue(rookie)).body.data;
    // The pool is server-only (Room System Rules #3, GDD 2026-12-11): the
    // queue view never names it, so a rookie's view looks like anyone's.
    expect(r).not.toHaveProperty('new_player_pool');
    const v = (await queue(vet)).body.data;
    expect(v).not.toHaveProperty('new_player_pool');
    expect(Object.keys(r).sort()).toEqual(Object.keys(v).sort());
    expect(v.state).toBe('searching');
    expect((await poll(rookie)).body.data.state).toBe('searching');
    // Pool off (0): everyone meets everyone.
    lobby.modes.drift_duel.new_player_pool_matches = 0;
    await queue(rookie);
    expect((await poll(rookie)).body.data.state).toBe('matched');
    await leave(rookie);
  });

  it('leave before the start: no penalty, no cooldown, the rival is re-queued', async () => {
    const a = h.newUser();
    const b = h.newUser();
    await queue(a);
    at(3 * SEC);
    const vb = (await queue(b)).body.data;
    const ta = await ticketFor(a, (await poll(a)).body.data);
    const matchId = ta.claims.match_id;

    at(6 * SEC);
    const left = await leave(b);
    expect(left.body.data.state).toBe('idle');
    const match = await h.matches.findById(matchId).lean<any>();
    expect(match.status).toBe('cancelled');
    expect(match.cancelReason).toBe('left_before_start');
    expect(match.startedAt).toBeNull();
    const va = (await poll(a)).body.data;
    expect(va).toMatchObject({ state: 'searching', requeued: true });
    expect(va.queued_at).toBe(T0.getTime()); // original queue time kept
    // A's stale ticket no longer starts anything.
    expect((await c().start(a, ta, 0)).body.data.status).toBe('cancelled');
    // No cooldown: B queues again at once and meets A.
    const again = (await queue(b)).body.data;
    expect(again.state).toBe('matched');
    expect(again.match.fusion_session).not.toBe(vb.match.fusion_session);
    await leave(a);
    await leave(b);
  });

  it('leave from versus (finish quit while open) re-queues only the others', async () => {
    const a = h.newUser();
    const b = h.newUser();
    await queue(a);
    const vb = (await queue(b)).body.data;
    const ta = await ticketFor(a, (await poll(a)).body.data);
    const tb = await ticketFor(b, vb);
    const quit = await c().finish(b, tb, 'quit');
    expect(quit.status).toBe(202);
    const match = await h.matches.findById(ta.claims.match_id).lean<any>();
    expect(match.status).toBe('cancelled');
    expect(match.queue.left).toEqual([b]);
    expect((await poll(a)).body.data.state).toBe('searching');
    expect((await poll(b)).body.data.state).toBe('idle');
    await leave(a);
  });

  it('a Captain who never arrives (crash in loading) does not start the match short', async () => {
    const a = h.newUser();
    const b = h.newUser();
    await queue(a);
    await queue(b);
    const ta = await ticketFor(a, (await poll(a)).body.data);
    const started = await c().start(a, ta, 0);
    expect(started.body.data.status).toBe('cancelled');
    expect((await poll(a)).body.data).toMatchObject({ state: 'searching', requeued: true });
    expect((await poll(b)).body.data.state).toBe('idle');
    await leave(a);
  });

  it('Elimination: 3 Captains after the wait + 2 bots; 5 Captains at once', async () => {
    const humans = [h.newUser(), h.newUser(), h.newUser()];
    for (const u of humans) await queue(u, 'elimination');
    expect((await poll(humans[0])).body.data.state).toBe('searching');
    at(20 * SEC);
    for (const u of humans) expect((await poll(u)).body.data.state).toBe('searching');
    // PLY-07a 'CAPTAINS 3/5'
    expect((await poll(humans[0])).body.data.fill).toEqual({ in: 3, of: 5 });
    at(30 * SEC);
    const v = (await poll(humans[0])).body.data;
    expect(v.state).toBe('matched');
    expect(v.match.ai_fill).toBe(2);
    expect(v.match.players).toHaveLength(5);
    expect(v.match.players.slice(0, 3).map((p: any) => p.you)).toEqual([true, false, false]);
    const tickets = [];
    for (const u of humans) {
      tickets.push(await ticketFor(u, (await poll(u)).body.data, 'elimination'));
    }
    const started = await c().start(humans[0], tickets[0], 1);
    expect(started.body.data.status).toBe('live');
    expect(started.body.data.roster).toHaveLength(5);

    at(60 * SEC);
    const five = [1, 2, 3, 4, 5].map(() => h.newUser());
    for (const u of five) await queue(u, 'elimination');
    const v5 = (await poll(five[0])).body.data;
    expect(v5.match.ai_fill).toBe(0);
    expect(v5.match.players).toHaveLength(5);
    for (const u of five) await leave(u);
  });

  it('mode switched off while searching → removed popup (PLY-03), no penalty', async () => {
    const a = h.newUser();
    await queue(a);
    blocked = { code: 'MODE_UNAVAILABLE', status: 409 };
    await svc().sweep();
    const v = (await poll(a)).body.data;
    expect(v).toMatchObject({ state: 'removed', removed: { code: 'MODE_UNAVAILABLE' } });
    expect(pushes.some((p) => p.userId === a && p.payload.state === 'removed')).toBe(true);
    const refused = await queue(a);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('MODE_UNAVAILABLE');
    blocked = { code: 'MAINTENANCE', status: 503 };
    expect((await queue(a)).status).toBe(503);
    expect((await leave(a)).body.data.state).toBe('idle');
  });

  it('disconnect while searching: no queue hold, the search restarts on reconnect', async () => {
    const a = h.newUser();
    await queue(a);
    at(16 * SEC); // no poll for 16 s
    await svc().sweep();
    expect((await poll(a)).body.data.state).toBe('idle'); // PLY-06c 'Search stopped'
    const again = (await queue(a)).body.data;
    expect(again.state).toBe('searching');
    expect(again.queued_at).toBe(T0.getTime() + 16 * SEC);
    await leave(a);
  });

  it('auto Duel / Elimination tickets need a queue match; strangers are refused', async () => {
    const a = h.newUser();
    const solo = await c().call('POST', '/matches/tickets', a, c().ticketBody({
      fusion_session: newFusionSession(),
    }));
    expect(solo.status).toBe(409);
    expect(solo.body.code).toBe('QUEUE_REQUIRED');

    const b = h.newUser();
    const x = h.newUser();
    await queue(a);
    const vb = (await queue(b)).body.data;
    const stranger = await c().call('POST', '/matches/tickets', x, c().ticketBody({
      fusion_session: vb.match.fusion_session,
    }));
    expect(stranger.status).toBe(409);
    expect(stranger.body.code).toBe('MATCH_NOT_RESERVED');
    // Custom rooms and Drift Club still take tickets without the queue.
    const club = await c().call('POST', '/matches/tickets', x, c().ticketBody({
      mode: 'drift_club',
      fusion_session: newFusionSession(),
    }));
    expect(club.status).toBe(200);
    await leave(a);
    await leave(b);
  });

  it('a match still being formed (slow bot lease) keeps its Captains matched', async () => {
    const a = h.newUser();
    await queue(a);
    const entries = h.conn.model(MatchmakingEntry.name);
    // claimed for a match whose row is not written yet (the server leases bots between claim and insert)
    const forming = Types.ObjectId.createFromTime(Math.floor(T0.getTime() / 1000));   // claimed now (test clock)
    await entries.updateOne(
      { userId: new Types.ObjectId(a) },
      { $set: { state: 'matched', matchId: forming, fusionSession: 'mm-forming' } },
    );
    expect((await poll(a)).body.data.state).toBe('searching');   // shown as searching, not re-queued
    expect((await entries.findOne({ userId: new Types.ObjectId(a) }).lean<any>()).state).toBe('matched');
    // a match that never appeared: back to the queue after the grace period
    const lost = Types.ObjectId.createFromTime(Math.floor(T0.getTime() / 1000) - 120);
    await entries.updateOne({ userId: new Types.ObjectId(a) }, { $set: { matchId: lost } });
    await poll(a);
    expect((await entries.findOne({ userId: new Types.ObjectId(a) }).lean<any>()).state).toBe('searching');
    await leave(a);
  });

  it('rejects modes without a queue', async () => {
    const a = h.newUser();
    expect((await queue(a, 'drift_club')).status).toBe(400);
    expect((await queue(a, 'training')).status).toBe(400);
  });
});

