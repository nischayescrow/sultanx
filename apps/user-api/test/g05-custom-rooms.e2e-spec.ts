/**
 * G05 Custom Rooms over HTTP against the development Mongo: the real
 * custom-room + match controllers, services and repositories on the lean
 * match app (`x-test-user` auth). Remote config, mode gate, friends, recent
 * players, blocks, profiles and the socket are stubbed. Covers Room System
 * R7–R26/R33, Friend R30/R31, Lobby Config R6, Drift Club R16, and the custom
 * match ticket (zero progression). Random user ids; their rooms and matches
 * are deleted afterwards.
 */
import {
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { LOBBY_DEFAULTS } from '../src/modules/config/keys/lobby.schema';
import type { LobbyConfig } from '../src/modules/config/keys/lobby.schema';
import { RemoteConfigService } from '../src/modules/config/config.service';
import {
  availabilityOf,
  ModeGateService,
} from '../src/modules/config/mode-gate.service';
import { CustomRoomController } from '../src/modules/custom-room/custom-room.controller';
import { CustomRoomService } from '../src/modules/custom-room/custom-room.service';
import { CustomRoomRepository } from '../src/modules/custom-room/repositories/custom-room.repository';
import {
  CustomRoom,
  CustomRoomSchema,
} from '../src/modules/custom-room/schemas/custom-room.schema';
import { FriendCardService } from '../src/modules/friend-req/friend-card.service';
import { FriendReqService } from '../src/modules/friend-req/friend-req.service';
import { GamemodeService } from '../src/modules/gamemode/gamemode.service';
import { GameModeCode } from '../src/modules/gamemode/types/game-mode-code';
import {
  CLUB_INVITE_LEAD_MS,
  CLUB_INVITE_MS,
} from '../src/modules/match/club-room-time';
import { MatchStatus } from '../src/modules/match/types/match.types';
import { PlayerBlockService } from '../src/modules/player-block/player-block.service';
import { RecentPlayerService } from '../src/modules/recent-player/recent-player.service';
import Redis from 'ioredis';
import { Types } from 'mongoose';
import { RedisService } from '../src/modules/redis/redis.service';
import { SocketService } from '../src/modules/socket/socket.service';
import {
  UserAccStatus,
  UserLiveStatus,
} from '../src/modules/user/schemas/user.schema';
import { UserService } from '../src/modules/user/user.service';
import type { MatchE2eApp } from './utils/match-e2e-app';
import {
  createMatchE2eApp,
  matchClient,
} from './utils/match-e2e-app';

const T0 = new Date('2026-10-29T10:00:00.000Z');
const SEC = 1000;

describe('G05 custom rooms (e2e)', () => {
  let h: MatchE2eApp;
  let lobby: LobbyConfig;
  let blocked: { code: string; status: number } | null = null;
  const pid = new Map<string, string>(); // user id → 10-digit Player ID
  const byPid = new Map<string, string>();
  const live = new Map<string, number>();
  const friends = new Map<string, Set<string>>();
  const recentOf = new Map<string, Set<string>>();
  const blockedBy = new Set<string>(); // `${viewer}>${target}`
  const pushes: { userId: string; event: string; payload: any }[] = [];
  const encounters: [string, string][] = [];
  /** BF38: a Captain's crew (tag + equipped emblem id), as the friend card reads it from the crew record. */
  const crewOf = new Map<string, { tag: string; emblem: number }>();
  let seq = 0;
  /** `RedisService` counters that expire on the test clock. */
  const keys = new Map<string, { n: number; until: number }>();
  const nowMs = () => h.clock.value.getTime();
  const alive = (k: string) => {
    const e = keys.get(k);
    if (e && e.until <= nowMs()) keys.delete(k);
    return keys.get(k);
  };
  const clockRedis = {
    get: async (k: string) => (alive(k) ? String(alive(k)!.n) : null),
    pttl: async (k: string) => (alive(k) ? alive(k)!.until - nowMs() : -2),
    del: async (k: string) => Number(keys.delete(k)),
    countAttempt: async (k: string, windowMs: number, limit: number, cooldownMs: number) => {
      const e = alive(k) ?? { n: 0, until: nowMs() + windowMs };
      e.n += 1;
      if (e.n === limit) e.until = nowMs() + cooldownMs;
      keys.set(k, e);
      return { count: e.n, ttlMs: e.until - nowMs() };
    },
  };

  const card = (id: string) => ({
    player_id: pid.get(id)!,
    username: `Captain${id.slice(-4)}`,
    photo_id: 1,
    photo_frame_id: 0,
    name_frame_id: 0,
    level: 5,
    rank: { rank_id: 6, name: 'Salik', sub_tier: 3 },
    crew_tag: crewOf.get(id)?.tag ?? null,
    crew_emblem_id: crewOf.get(id)?.emblem ?? null,
  });

  beforeAll(async () => {
    h = await createMatchE2eApp({
      controllers: [CustomRoomController],
      models: [{ name: CustomRoom.name, schema: CustomRoomSchema }],
      providers: [
        CustomRoomService,
        CustomRoomRepository,
        {
          provide: RemoteConfigService,
          useValue: { get: async (key: string) => (key === 'lobby' ? lobby : null) },
        },
        {
          provide: FriendCardService,
          useValue: {
            cards: async (_viewer: string, ids: string[]) =>
              new Map(
                ids
                  .filter((id) => pid.has(id))
                  .map((id) => [
                    id,
                    { card: card(id), raw: { live_status: live.get(id) ?? 1 } },
                  ]),
              ),
          },
        },
        {
          provide: FriendReqService,
          useValue: {
            getAllFriendIds: async (id: string) => [...(friends.get(id) ?? [])],
          },
        },
        {
          provide: RecentPlayerService,
          useValue: {
            recordEncounter: async (a: string, b: string) => {
              encounters.push([a, b]);
            },
            findByRecentPlayerId: async (a: string, b: string) =>
              recentOf.get(a)?.has(b) ? { _id: 'x' } : null,
          },
        },
        {
          provide: PlayerBlockService,
          useValue: {
            isBlockedBy: async (viewer: string, target: string) =>
              blockedBy.has(`${viewer}>${target}`),
          },
        },
        {
          provide: UserService,
          useValue: {
            findStatusByPlayerId: async (p: string) =>
              byPid.has(p)
                ? { id: byPid.get(p)!, accStatus: UserAccStatus.ACTIVE }
                : null,
            setLiveStatus: async (id: string, s: number) => {
              live.set(id, s);
            },
          },
        },
        {
          provide: GamemodeService,
          useValue: { findByCode: async () => ({ _id: 'gm' }) },
        },
        {
          provide: SocketService,
          useValue: {
            emitToUser: (userId: string, event: string, payload: unknown) =>
              pushes.push({ userId, event, payload }),
          },
        },
        // R18 try counter on the virtual clock (the Lua script itself runs on
        // the local Redis in its own test below).
        { provide: RedisService, useValue: clockRedis },
      ],
    });
    const gate = h.app.get(ModeGateService) as any;
    gate.assertCanStart = async () => {
      if (!blocked) return;
      const body = { statusCode: blocked.status, code: blocked.code, message: 'off' };
      throw blocked.status === 503
        ? new ServiceUnavailableException(body)
        : new ConflictException(body);
    };
    gate.availability = async (code: GameModeCode) => availabilityOf(code, lobby);
  });

  afterAll(async () => {
    await h.conn.model(CustomRoom.name).deleteMany({
      'members.userId': { $in: h.users },
    });
    await h.conn.model(CustomRoom.name).deleteMany({ hostId: { $in: h.users } });
    await h?.close();
  });

  beforeEach(() => {
    h.clock.value = T0;
    blocked = null;
    lobby = structuredClone(LOBBY_DEFAULTS);
    pushes.length = 0;
    encounters.length = 0;
  });

  const at = (ms: number) => {
    h.clock.value = new Date(T0.getTime() + ms);
  };
  /** Moves the clock in 10 s steps; the given lobby players poll (heartbeat) at each step. */
  async function advance(toMs: number, id: string, ...polling: string[]) {
    let now = h.clock.value.getTime() - T0.getTime();
    while (now < toMs) {
      now = Math.min(toMs, now + 10 * SEC);
      at(now);
      for (const u of polling) await read(u, id);
    }
  }
  const user = () => {
    const id = h.newUser();
    const p = String(7_000_000_000 + Date.now() % 1_000_000 * 100 + ++seq).slice(0, 10);
    pid.set(id, p);
    byPid.set(p, id);
    live.set(id, UserLiveStatus.ONLINE);
    return id;
  };
  const befriend = (a: string, b: string) => {
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!friends.has(x)) friends.set(x, new Set());
      friends.get(x)!.add(y);
    }
  };

  async function req(method: 'GET' | 'POST', u: string, url: string, payload?: object) {
    const res = await h.app.inject({
      method,
      url,
      payload,
      headers: { 'x-test-user': u },
    });
    return { status: res.statusCode, body: res.json() };
  }
  const create = (u: string, mode = 'elimination', visibility = 'public', password?: string) =>
    req('POST', u, '/custom-rooms', { mode, visibility, ...(password ? { password } : {}) });
  const join = (u: string, id: string, password?: string) =>
    req('POST', u, `/custom-rooms/${id}/join`, password ? { password } : {});
  const read = (u: string, id: string) => req('GET', u, `/custom-rooms/${id}`);
  const start = (u: string, id: string) => req('POST', u, `/custom-rooms/${id}/start`);
  const leave = (u: string, id: string) => req('POST', u, `/custom-rooms/${id}/leave`);

  async function room(host: string, mode = 'elimination', visibility = 'public', password?: string) {
    const r = await create(host, mode, visibility, password);
    expect(r.status).toBe(201);
    return r.body.data.room_id as string;
  }
  async function filled(mode: string, n: number, visibility = 'public') {
    const users = Array.from({ length: n }, user);
    const id = await room(users[0], mode, visibility, visibility === 'private' ? 'SAQR77' : undefined);
    for (const u of users.slice(1)) {
      const j = await join(u, id, visibility === 'private' ? 'SAQR77' : undefined);
      expect(j.status).toBe(200);
    }
    return { id, users };
  }

  it('create: Room ID 1000–9999, capacity by mode, one room per Captain, password 4–8 (R4–R11)', async () => {
    const a = user();
    const r = await create(a, 'elimination');
    expect(r.status).toBe(201);
    const v = r.body.data;
    expect(Number(v.room_id)).toBeGreaterThanOrEqual(1000);
    expect(Number(v.room_id)).toBeLessThanOrEqual(9999);
    expect(v).toMatchObject({
      mode: 'elimination', visibility: 'public', capacity: 5, state: 'waiting',
      is_host: true, start_needs: 5, can_start: false, password: null,
      spectators: { count: 0, cap: 5, me: false }, club: null,
    });
    expect(v.players).toHaveLength(1);
    expect(v.players[0]).toMatchObject({ host: true, me: true });
    expect(live.get(a)).toBe(UserLiveStatus.IN_ROOM);

    const again = await create(a, 'drift_duel');
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ code: 'ALREADY_IN_ROOM', room_id: v.room_id });

    const b = user();
    expect((await create(b, 'drift_duel', 'private')).body.code).toBe('PASSWORD_REQUIRED');
    expect((await create(b, 'drift_duel', 'private', 'abc')).body.code).toBe('PASSWORD_REQUIRED');
    expect((await create(b, 'drift_duel', 'private', 'abcdefghi')).body.code).toBe('PASSWORD_REQUIRED');
    const p = await create(b, 'drift_duel', 'private', 'SAQR77');
    expect(p.body.data).toMatchObject({ capacity: 2, visibility: 'private', password: 'SAQR77' });
    expect(live.get(b)).toBe(UserLiveStatus.IN_PRIVATE_ROOM);
    const club = await create(user(), 'drift_club');
    expect(club.body.data).toMatchObject({ capacity: lobby.club.room_size, start_needs: 1 });
    expect((await create(user(), 'royal_chase')).status).toBe(400);

    expect((await read(a, 'abcd')).status).toBe(400);
    expect((await read(a, '0999')).status).toBe(400);
  });

  it('list: open rooms only, most open slots first then newest, private flagged (R12–R14)', async () => {
    const lonely = await room(user(), 'drift_duel');
    at(1 * SEC);
    const priv = await room(user(), 'drift_duel', 'private', 'SAQR77');
    at(2 * SEC);
    const full = await filled('drift_duel', 2);
    const viewer = user();
    const l = await req('GET', viewer, '/custom-rooms?mode=drift_duel');
    expect(l.status).toBe(200);
    const ids = l.body.data.rooms.map((r: any) => r.room_id);
    expect(ids).not.toContain(full.id);
    expect(ids.indexOf(priv)).toBeLessThan(ids.indexOf(lonely)); // same open slots → newest first
    const row = l.body.data.rooms.find((r: any) => r.room_id === priv);
    expect(row).toMatchObject({ visibility: 'private', players: 1, capacity: 2 });
    expect(row.host.player_id).toMatch(/^\d{10}$/);
    expect(l.body.data).toMatchObject({ refresh_s: 5, my_room_id: null });
    expect((await req('GET', viewer, '/custom-rooms?mode=dhc_long')).status).toBe(400);
  });

  it('private join: password, 5 wrong tries → 60 s cooldown (R17/R18); encounters → Recent (Friend R16)', async () => {
    const host = user();
    const id = await room(host, 'elimination', 'private', 'SAQR77');
    const g = user();
    expect((await join(g, id)).body.code).toBe('PASSWORD_REQUIRED');
    for (let i = 1; i <= 4; i++) {
      const w = await join(g, id, 'nope');
      expect(w.status).toBe(403);
      expect(w.body).toMatchObject({ code: 'WRONG_PASSWORD', tries_left: 5 - i });
    }
    const fifth = await join(g, id, 'nope');
    expect(fifth.status).toBe(429);
    expect(fifth.body).toMatchObject({ code: 'PASSWORD_COOLDOWN', retry_after_s: 60 });
    await advance(18 * SEC, id, host);
    const still = await join(g, id, 'SAQR77');
    expect(still.status).toBe(429);
    expect(still.body.retry_after_s).toBe(42);
    await advance(61 * SEC, id, host);
    const ok = await join(g, id, 'SAQR77');
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ is_host: false, password: null, invites: [] });
    expect(encounters).toEqual([[g, host]]);
  });

  it('start: host only, timed modes need every slot (R22); countdown, ticket, no late join (R26); back to the lobby after the match', async () => {
    const { id, users } = await filled('elimination', 4);
    const [host, g] = users;
    expect((await read(host, id)).body.data.can_start).toBe(false);
    const short = await start(host, id);
    expect(short.status).toBe(409);
    expect(short.body).toMatchObject({ code: 'ROOM_NOT_FULL', players: 4, needs: 5 });
    const last = user();
    expect((await join(last, id)).status).toBe(200);
    expect((await start(g, id)).body.code).toBe('NOT_HOST');
    expect((await read(host, id)).body.data.can_start).toBe(true);

    const c = matchClient(h);
    const early = await c.call('POST', '/matches/tickets', host,
      c.ticketBody({ mode: 'elimination', room_kind: 'custom', room_code: id }));
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('ROOM_STATE');

    const s = await start(host, id);
    expect(s.status).toBe(200);
    const v = s.body.data;
    expect(v.state).toBe('starting');
    expect(v.starts_at).toBe(T0.getTime() + 5 * SEC);
    expect(v.fusion_session).toMatch(new RegExp(`^cr-${id}-`));
    expect(live.get(g)).toBe(UserLiveStatus.IN_GAME);
    expect(pushes.filter((p) => p.event === 'custom-room:update' && p.payload.event === 'start')).toHaveLength(5);

    at(6 * SEC);
    expect((await read(host, id)).body.data.state).toBe('live');
    expect((await join(user(), id)).body.code).toBe('ROOM_STARTED');

    const stranger = user();
    const foreign = await c.call('POST', '/matches/tickets', stranger,
      c.ticketBody({ mode: 'elimination', room_kind: 'custom', room_code: id, fusion_session: v.fusion_session }));
    expect(foreign.status).toBe(403);
    expect(foreign.body.code).toBe('NOT_MEMBER');
    const wrongSession = await c.call('POST', '/matches/tickets', host,
      c.ticketBody({ mode: 'elimination', room_kind: 'custom', room_code: id }));
    expect(wrongSession.body.code).toBe('ROOM_STATE');

    const t = await c.ticket(host, {
      mode: 'elimination', room_kind: 'custom', room_code: id, fusion_session: v.fusion_session,
    });
    // Room R2 / GMS R17: zero progression, never ranked, no bot fill.
    expect(t.claims).toMatchObject({ room_kind: 'custom', progression: false, ranked: false, bot_fill_at: null });
    for (const u of users.slice(1).concat(last)) {
      await c.ticket(u, { mode: 'elimination', room_kind: 'custom', room_code: id, fusion_session: v.fusion_session });
    }
    const inRoom = (await read(host, id)).body.data;
    expect(inRoom.match_id).toBe(t.claims.match_id);
    expect((await c.start(host, t, 1)).body.code).toBe('AI_FILL_NOT_ALLOWED');
    expect((await c.start(host, t)).status).toBe(200);

    await h.matches.updateOne({ _id: t.claims.match_id }, { $set: { status: MatchStatus.SETTLED } });
    const back = (await read(host, id)).body.data;
    expect(back).toMatchObject({ state: 'waiting', fusion_session: null, match_id: null });
    expect(back.players).toHaveLength(5);
    expect(live.get(g)).toBe(UserLiveStatus.IN_ROOM);
  });

  it('Drift Club: Start with 1, late join any time (R22/R26); host challenge + 60 s cooldown (DC R16)', async () => {
    const host = user();
    const id = await room(host, 'drift_club', 'private', 'SAQR77');
    const s = await start(host, id);
    expect(s.body.data).toMatchObject({ state: 'live', club: { challenge: null } });
    const late = user();
    expect((await join(late, id, 'SAQR77')).status).toBe(200);

    const c = matchClient(h);
    const t = await c.ticket(late, {
      mode: 'drift_club', room_kind: 'custom', room_code: id, fusion_session: s.body.data.fusion_session,
    });
    expect(t.claims).toMatchObject({ room_kind: 'custom', progression: false });

    expect((await req('POST', late, `/custom-rooms/${id}/club/challenge`, { challenge_id: 'CH-01' })).body.code).toBe('NOT_HOST');
    pushes.length = 0;
    const ch = await req('POST', host, `/custom-rooms/${id}/club/challenge`, { challenge_id: 'CH-02' });
    expect(ch.status).toBe(200);
    // DC #16 (MF9): Start sends the 10 s invite first, then the 60 s run. The
    // invite opens 2 s after the press (D6 delivery lead): every member gets the full ring.
    expect(CLUB_INVITE_LEAD_MS).toBe(2 * SEC);
    const inviteAt = T0.getTime() + CLUB_INVITE_LEAD_MS;
    const go = inviteAt + CLUB_INVITE_MS;
    const end = go + lobby.club.challenge_s * SEC;
    const challenge = {
      challenge_id: 'CH-02', invite_at: inviteAt, started_at: go, ends_at: end, next_at: end + 60 * SEC,
    };
    expect(go - T0.getTime()).toBe(12 * SEC);
    expect(ch.body.data.club.challenge).toEqual(challenge);
    expect(ch.body.data.server_time).toBe(T0.getTime());
    // The club_challenge nudge carries the same challenge to every member (no re-read needed for the card).
    for (const u of [host, late]) {
      const nudge = pushes.find((p) => p.userId === u && p.event === 'custom-room:update' && p.payload.event === 'club_challenge');
      expect(nudge?.payload).toEqual({
        room_id: id, rev: ch.body.data.rev, event: 'club_challenge', actor: host, challenge,
      });
    }
    await advance(go - T0.getTime() + lobby.club.challenge_s * SEC + 30 * SEC, id, host, late);
    const cool = await req('POST', host, `/custom-rooms/${id}/club/challenge`, { challenge_id: 'CH-01' });
    expect(cool.body).toMatchObject({ code: 'CHALLENGE_COOLDOWN', next_at: end + 60 * SEC });
    await advance(go - T0.getTime() + lobby.club.challenge_s * SEC + 61 * SEC, id, host, late);
    expect((await req('POST', host, `/custom-rooms/${id}/club/challenge`, { challenge_id: 'CH-01' })).status).toBe(200);
    expect((await req('POST', host, `/custom-rooms/${id}/club/challenge`, { challenge_id: 'CH-99' })).status).toBe(400);

    // R25: a Drift Club room closes as soon as the last player leaves.
    expect((await leave(host, id)).body.data.left).toBe(true);
    // other nudges keep their shape (no challenge key)
    const hostNudge = pushes.find((p) => p.userId === late && p.event === 'custom-room:update' && p.payload.event === 'host');
    expect(hostNudge?.payload).toEqual({ room_id: id, rev: expect.any(Number), event: 'host', actor: host });
    expect((await read(late, id)).body.data.host_player_id).toBe(pid.get(late));
    await leave(late, id);
    expect((await read(late, id)).status).toBe(404);
  });

  it('kick: host only, before the start; the player is told and cannot come back (R10, ROOM-06c)', async () => {
    const { id, users } = await filled('elimination', 3);
    const [host, a, b] = users;
    expect((await req('POST', a, `/custom-rooms/${id}/kick`, { player_id: pid.get(b) })).body.code).toBe('NOT_HOST');
    const k = await req('POST', host, `/custom-rooms/${id}/kick`, { player_id: pid.get(b) });
    expect(k.status).toBe(200);
    expect(k.body.data.players).toHaveLength(2);
    expect(pushes).toContainEqual({ userId: b, event: 'custom-room:removed', payload: { room_id: id } });
    expect(live.get(b)).toBe(UserLiveStatus.ONLINE);
    // user decision 2026-10-29: a removed player cannot come back to that room
    const back = await join(b, id);
    expect(back.status).toBe(409);
    expect(back.body).toMatchObject({ code: 'KICKED', room_id: id });
    befriend(host, b);
    const reinvite = await req('POST', host, `/custom-rooms/${id}/invites`, { player_id: pid.get(b) });
    expect(reinvite.body.code).toBe('KICKED');
    expect((await join(user(), id)).status).toBe(200);

    const duel = await filled('drift_duel', 2);
    await start(duel.users[0], duel.id);
    const late = await req('POST', duel.users[0], `/custom-rooms/${duel.id}/kick`, { player_id: pid.get(duel.users[1]) });
    expect(late.body.code).toBe('KICK_NOT_ALLOWED');
  });

  it('host leaves: role passes to the longest-joined, the old host cannot come back (R23)', async () => {
    const { id, users } = await filled('elimination', 3);
    const [host, first, second] = users;
    expect((await leave(host, id)).body.data.left).toBe(true);
    const v = (await read(second, id)).body.data;
    expect(v.host_player_id).toBe(pid.get(first));
    expect((await read(first, id)).body.data.is_host).toBe(true);
    expect(pushes.some((p) => p.payload?.event === 'host')).toBe(true);
    const back = await join(host, id);
    expect(back.body.code).toBe('HOST_LEFT');
    // the new Host's invite to them is refused too (it could never be accepted)
    befriend(first, host);
    const invite = await req('POST', first, `/custom-rooms/${id}/invites`, { player_id: pid.get(host) });
    expect(invite.status).toBe(409);
    expect(invite.body.code).toBe('HOST_LEFT');
  });

  it('MF9 room timer: from Start, listed with ends_at (late join) until the last 5 min; then no join / invite / friend Join, open invites expire; no Host start in the last 3 min; closes at 0:00 (DC #59–63, R13/R21/R26)', async () => {
    lobby.club.room_min = 10;
    const host = user();
    const id = await room(host, 'drift_club');
    // ROOM-06i / ROOM-02c: room length shown in the lobby; no end before Start.
    const waiting = (await read(host, id)).body.data;
    expect(waiting.club).toMatchObject({ room_s: 600, ends_at: null });
    at(25 * SEC);
    await read(host, id); // lobby heartbeat
    at(30 * SEC); // lobby time is not counted (#59)
    const s = (await start(host, id)).body.data;
    const endsAt = T0.getTime() + 30 * SEC + 600 * SEC;
    expect(s.club).toMatchObject({ room_s: 600, ends_at: endsAt });

    // The room's match records end with the room (#63).
    const c = matchClient(h);
    const t = await c.ticket(host, {
      mode: 'drift_club', room_kind: 'custom', room_code: id, fusion_session: s.fusion_session,
    });
    const m = await h.conn.collection('matches').findOne({ _id: new Types.ObjectId(t.claims.match_id) });
    expect(m?.club?.ends_at?.getTime()).toBe(endsAt);
    expect(m?.deadlineAt?.getTime()).toBe(endsAt);

    // ROOM-01b: started Drift Club room listed with its end (TIME LEFT).
    const list = async () =>
      (await req('GET', user(), '/custom-rooms?mode=drift_club')).body.data.rooms.find((r: any) => r.room_id === id);
    expect(await list()).toMatchObject({ state: 'live', ends_at: endsAt });

    // An invite sent before the last 5 min carries the room end (ROOM-05c).
    const f = user(), g = user(), late = user(), member = user();
    befriend(host, f); befriend(host, g); befriend(host, late);
    const inv = (u: string) => req('POST', host, `/custom-rooms/${id}/invites`, { player_id: pid.get(u) });
    await advance(4 * 60 * SEC, id, host);
    expect((await join(member, id)).status).toBe(200);
    expect((await inv(f)).status).toBe(200);
    const ev = pushes.find((p) => p.userId === f && p.event === 'custom-room:invite:received')!;
    expect(ev.payload.invite.room_ends_at).toBe(endsAt);
    // friend rooms list carries it too (friend Join shows time left)
    const svc = h.app.get(CustomRoomService);
    expect((await svc.friendRooms(late)).find((r) => r.room_id === id)).toMatchObject({ ends_at: endsAt });

    // Last 3 min + a bit before: Host start is still allowed at 7:00 left …
    expect((await req('POST', host, `/custom-rooms/${id}/club/challenge`, { challenge_id: 'CH-01' })).status).toBe(200);

    // … last 5 min (#61): hidden, join / invite / friend Join refused, open invite expired.
    pushes.length = 0;
    await advance(30 * SEC + 5 * 60 * SEC + 1 * SEC, id, host, member);
    expect(await list()).toBeUndefined();
    expect((await join(late, id)).body.code).toBe('ROOM_ENDING');
    expect((await req('POST', late, '/custom-rooms/friends/join', { player_id: pid.get(host) })).body.code).toBe('ROOM_ENDING');
    expect((await inv(g)).body.code).toBe('ROOM_ENDING');
    expect((await svc.friendRooms(late)).find((r) => r.room_id === id)).toBeUndefined();
    const hv = (await read(host, id)).body.data;
    expect(hv.invites.find((i: any) => i.player_id === pid.get(f)).state).toBe('expired');
    expect(pushes.some((p) => p.userId === f && p.event === 'custom-room:invite:ended' && p.payload.reason === 'ending')).toBe(true);
    const acc = await req('POST', f, `/custom-rooms/invites/${ev.payload.invite.id}/accept`);
    expect(acc.body.code).toBe('INVITE_EXPIRED');

    // A member's first (or reconnect) ticket is refused in the last 5 min (#65).
    const t2 = await c.call('POST', '/matches/tickets', member, c.ticketBody({
      mode: 'drift_club', room_kind: 'custom', room_code: id, fusion_session: s.fusion_session,
    }));
    expect(t2.body).toMatchObject({ statusCode: 409, code: 'CLUB_ROOM_ENDING' });

    // #62 is judged where the invite opens: a Start at 3:01 left would ring
    // from 2:59 left (2 s lead), so HUD-15b ROOM ENDS SOON already.
    await advance(30 * SEC + 7 * 60 * SEC - 1 * SEC, id, host, member);
    const edge = await req('POST', host, `/custom-rooms/${id}/club/challenge`, { challenge_id: 'CH-02' });
    expect(edge.body).toMatchObject({ code: 'ROOM_ENDS_SOON', ends_at: endsAt });

    // Last 3 min (#62): HUD-15b ROOM ENDS SOON.
    await advance(30 * SEC + 7 * 60 * SEC + 1 * SEC, id, host, member);
    const soon = await req('POST', host, `/custom-rooms/${id}/club/challenge`, { challenge_id: 'CH-02' });
    expect(soon.body).toMatchObject({ code: 'ROOM_ENDS_SOON', ends_at: endsAt });

    // 0:00 (#63): closed for everyone with reason time_ended (ROOM-01c).
    pushes.length = 0;
    await advance(30 * SEC + 600 * SEC, id, host, member);
    expect((await read(host, id)).status).toBe(404);
    expect(pushes.find((p) => p.userId === host && p.event === 'custom-room:closed')?.payload).toMatchObject({
      room_id: id, reason: 'time_ended',
    });
  });

  it('invites: friends / Recent only, 2 min, accept skips the password, decline, ends when the room fills (R19–R21, Friend R30)', async () => {
    const host = user();
    const id = await room(host, 'drift_duel', 'private', 'SAQR77');
    const stranger = user();
    const inv = (u: string) => req('POST', host, `/custom-rooms/${id}/invites`, { player_id: pid.get(u) });
    expect((await inv(stranger)).body.code).toBe('INVITE_NOT_ALLOWED');

    const f1 = user(), f2 = user(), f3 = user();
    befriend(host, f1); befriend(host, f2);
    recentOf.set(host, new Set([f3]));
    live.set(f2, UserLiveStatus.IN_GAME);
    expect((await inv(f2)).body.code).toBe('INVITEE_BUSY');
    live.set(f2, UserLiveStatus.OFFLINE);
    expect((await inv(f2)).body.code).toBe('INVITEE_OFFLINE');
    live.set(f2, UserLiveStatus.ONLINE);
    blockedBy.add(`${f2}>${host}`);
    expect((await inv(f2)).body.code).toBe('INVITE_NOT_ALLOWED');
    blockedBy.delete(`${f2}>${host}`);

    const sent = await inv(f1);
    expect(sent.status).toBe(200);
    const row = sent.body.data.invites.find((i: any) => i.player_id === pid.get(f1));
    expect(row.state).toBe('invited');
    expect(row.expires_at).toBe(new Date(T0.getTime() + 120 * SEC).toISOString());
    const ev = pushes.find((p) => p.userId === f1 && p.event === 'custom-room:invite:received')!;
    expect(ev.payload.invite).toMatchObject({
      room_id: id, room_code: id, mode: 'drift_duel', mode_type: 0, max_players: 2,
      players: 1, has_password: true, sender: { player_id: pid.get(host) },
      // ROOM-05a timer: the invitee's clock skew without a room read
      server_time: T0.getTime(),
    });
    expect((await inv(f1)).body.code).toBe('INVITE_PENDING');

    // expiry
    await advance(121 * SEC, id, host);
    const gone = await req('POST', f1, `/custom-rooms/invites/${ev.payload.invite.id}/accept`);
    expect(gone.body.code).toBe('INVITE_EXPIRED');
    expect((await read(host, id)).body.data.invites[0].state).toBe('expired');

    // decline → Declined on the host panel
    const again = await inv(f1);
    const id2 = again.body.data.invites.find((i: any) => i.player_id === pid.get(f1)).invite_id;
    expect((await req('POST', f1, `/custom-rooms/invites/${id2}/decline`)).status).toBe(200);
    expect((await read(host, id)).body.data.invites.find((i: any) => i.invite_id === id2).state).toBe('declined');

    // recent player accepts (no password), another pending invite ends: room filled
    pushes.length = 0;
    const r3 = await inv(f3);
    const id3 = r3.body.data.invites.find((i: any) => i.player_id === pid.get(f3)).invite_id;
    await inv(f2);
    const acc = await req('POST', f3, `/custom-rooms/invites/${id3}/accept`);
    expect(acc.status).toBe(200);
    expect(acc.body.data.players).toHaveLength(2);
    expect(pushes.some((p) => p.userId === f2 && p.event === 'custom-room:invite:ended' && p.payload.reason === 'filled')).toBe(true);
    const states = (await read(host, id)).body.data.invites;
    expect(states.find((i: any) => i.player_id === pid.get(f3)).state).toBe('accepted');
    expect(states.find((i: any) => i.player_id === pid.get(f2)).state).toBe('expired');
  });

  it('friend join: public rooms only (Friend R31, Room R33); friend rooms list', async () => {
    const host = user();
    const pub = await room(host, 'elimination');
    const me = user();
    expect((await req('POST', me, '/custom-rooms/friends/join', { player_id: pid.get(host) })).body.code).toBe('NOT_FRIEND');
    befriend(host, me);
    const list = await req('GET', me, '/custom-rooms/friends');
    expect(list.body.data).toContainEqual({
      player_id: pid.get(host), action: 'join', spectators: { count: 0, cap: 5 },
      room_id: pub, mode: 'elimination', players: 1, capacity: 5, state: 'waiting', ends_at: null,
    });
    const j = await req('POST', me, '/custom-rooms/friends/join', { player_id: pid.get(host) });
    expect(j.status).toBe(200);
    expect(j.body.data.room_id).toBe(pub);

    const privHost = user();
    const priv = await room(privHost, 'elimination', 'private', 'SAQR77');
    const other = user();
    befriend(privHost, other);
    expect((await req('GET', other, '/custom-rooms/friends')).body.data.map((r: any) => r.room_id)).not.toContain(priv);
    expect((await req('POST', other, '/custom-rooms/friends/join', { player_id: pid.get(privHost) })).body.code).toBe('ROOM_PRIVATE');
  });

  it('maintenance → 503 on create / join / start; mode switched off closes a waiting room (LC-R6)', async () => {
    const { id, users } = await filled('drift_duel', 2);
    blocked = { code: 'MAINTENANCE', status: 503 };
    expect((await create(user(), 'elimination')).status).toBe(503);
    expect((await join(user(), id)).status).toBe(503);
    expect((await start(users[0], id)).status).toBe(503);
    blocked = null;

    lobby.modes.drift_duel.custom_enabled = false;
    lobby.modes.drift_duel.message = { en: 'Duel rooms are paused' };
    expect((await read(users[1], id)).status).toBe(404);
    const closed = pushes.filter((p) => p.event === 'custom-room:closed');
    expect(closed).toHaveLength(2);
    expect(closed[0].payload).toEqual({ room_id: id, reason: 'mode_off', message: 'Duel rooms are paused' });
    expect(live.get(users[0])).toBe(UserLiveStatus.ONLINE);
  });

  it('empty timed room frees its ID after 5 min (R25); silent lobby players are dropped', async () => {
    const { id, users } = await filled('elimination', 2);
    at(20 * SEC);
    await read(users[0], id); // heartbeat for the host only
    at(40 * SEC);
    const v = (await read(users[0], id)).body.data;
    expect(v.players).toHaveLength(1);

    await leave(users[0], id);
    const svc = h.app.get(CustomRoomService);
    at(40 * SEC + 4 * 60 * SEC);
    await svc.sweep();
    const row = await h.conn.model(CustomRoom.name).findOne({ code: id, members: { $size: 0 } }).lean<any>();
    expect(row?.state).toBe('waiting');
    at(40 * SEC + 5 * 60 * SEC + SEC);
    await svc.sweep();
    const closed = await h.conn.model(CustomRoom.name).findById(row._id).lean<any>();
    expect(closed).toMatchObject({ state: 'closed', closedReason: 'empty' });
    expect(closed.activeCode).toBeUndefined();
  });

  it('private join: 30 parallel wrong guesses check only 5, then the cooldown holds even for the right password (R18)', async () => {
    const host = user();
    const id = await room(host, 'elimination', 'private', 'SAQR77');
    const g = user();
    const res = await Promise.all(
      Array.from({ length: 30 }, (_, i) => join(g, id, `bad${i}x`)),
    );
    const codes = res.map((r) => r.body.code);
    expect(codes.filter((c) => c === 'WRONG_PASSWORD')).toHaveLength(4);
    expect(codes.filter((c) => c === 'PASSWORD_COOLDOWN')).toHaveLength(26);
    expect((await join(g, id, 'SAQR77')).body).toMatchObject({ code: 'PASSWORD_COOLDOWN', retry_after_s: 60 });
    expect((await join(g, id)).body.code).toBe('PASSWORD_COOLDOWN');
    await advance(61 * SEC, id, host);
    expect((await join(g, id, 'SAQR77')).status).toBe(200);
    // the right password cleared the counter
    expect([...keys.keys()].some((k) => k.endsWith(`:${g}`))).toBe(false);
  });

  it('list: an older open room shows behind 50 newer full rooms; joinable rows only, most open slots first (R13/R14)', async () => {
    const open = await room(user(), 'drift_duel');
    for (let i = 0; i < 50; i++) await filled('drift_duel', 2);
    const l = await req('GET', user(), '/custom-rooms?mode=drift_duel');
    const rows = l.body.data.rooms;
    expect(rows.map((r: any) => r.room_id)).toContain(open);
    expect(rows.every((r: any) => r.players < r.capacity)).toBe(true);

    const clubHost = user();
    const club = await room(clubHost, 'drift_club');
    expect((await start(clubHost, club)).body.data.state).toBe('live');
    const four = await filled('elimination', 4);
    const two = await filled('elimination', 2);
    const full = await filled('elimination', 5);
    await start(full.users[0], full.id);
    const e = (await req('GET', user(), '/custom-rooms?mode=elimination')).body.data.rooms;
    const ids = e.map((r: any) => r.room_id);
    expect(ids).not.toContain(full.id);
    expect(ids.indexOf(two.id)).toBeLessThan(ids.indexOf(four.id));
    const slots = e.map((r: any) => r.capacity - r.players);
    expect(slots).toEqual([...slots].sort((a, b) => b - a));
    const c = (await req('GET', user(), '/custom-rooms?mode=drift_club')).body.data.rooms;
    expect(c.find((r: any) => r.room_id === club)).toMatchObject({ state: 'live' });
  });

  it('list all: every live mode in one list; full / started timed rooms hidden, a started Drift Club room listed until its last 5 min; most open slots first (Room #12/#13, ROOM-01a)', async () => {
    // Started with a 5 min room: under 5 min left 10 s later (#61), so hidden.
    lobby.club.room_min = 5;
    const endingHost = user();
    const ending = await room(endingHost, 'drift_club');
    expect((await start(endingHost, ending)).body.data.state).toBe('live');
    lobby.club.room_min = 10;
    at(10 * SEC);
    const duel = await room(user(), 'drift_duel');
    const duelFull = await filled('drift_duel', 2);
    const duelStarted = await filled('drift_duel', 2);
    await start(duelStarted.users[0], duelStarted.id);
    const elim = await filled('elimination', 2);
    const elimPriv = await room(user(), 'elimination', 'private', 'SAQR77');
    const club = await filled('drift_club', 2);
    expect((await start(club.users[0], club.id)).body.data.state).toBe('live');
    const endsAt = T0.getTime() + 10 * SEC + 600 * SEC;
    const clubLobby = await room(user(), 'drift_club');

    const l = await req('GET', user(), '/custom-rooms?mode=all');
    expect(l.status).toBe(200);
    expect(l.body.data).toMatchObject({ mode: 'all', refresh_s: 5, my_room_id: null });
    const rows = l.body.data.rooms;
    const ids: string[] = rows.map((r: any) => r.room_id);
    for (const hidden of [duelFull.id, duelStarted.id, ending]) expect(ids).not.toContain(hidden);
    // 7 · 6 · 4 · 3 · 1 open slots, across modes.
    const mine = [clubLobby, club.id, elimPriv, elim.id, duel];
    expect(ids.filter((id) => mine.includes(id))).toEqual(mine);
    const slots = rows.map((r: any) => r.capacity - r.players);
    expect(slots).toEqual([...slots].sort((a, b) => b - a));
    expect(rows.length).toBeLessThanOrEqual(50);
    const byId = (id: string) => rows.find((r: any) => r.room_id === id);
    expect(byId(club.id)).toMatchObject({ mode: 'drift_club', state: 'live', players: 2, ends_at: endsAt });
    expect(byId(clubLobby)).toMatchObject({ mode: 'drift_club', state: 'waiting', ends_at: null });
    expect(byId(elimPriv)).toMatchObject({ mode: 'elimination', visibility: 'private', players: 1, capacity: 5 });
    expect(byId(duel)).toMatchObject({ mode: 'drift_duel', players: 1, capacity: 2, ends_at: null });

    // The mode tabs answer as before (old app builds).
    const tab = (await req('GET', user(), '/custom-rooms?mode=drift_club')).body.data;
    expect(tab.mode).toBe('drift_club');
    expect(tab.rooms.every((r: any) => r.mode === 'drift_club')).toBe(true);
    const tabIds = tab.rooms.map((r: any) => r.room_id);
    expect(tabIds).toEqual(expect.arrayContaining([club.id, clubLobby]));
    expect(tabIds).not.toContain(ending);
    expect((await req('GET', user(), '/custom-rooms?mode=royal_chase')).status).toBe(400);
  });

  it('BF38: Custom Room and Drift Club seats carry crew_emblem_id beside crew_tag; a crewless Captain has neither (Crew #10)', async () => {
    for (const mode of ['drift_duel', 'drift_club']) {
      const [crewed, crewless] = [user(), user()];
      crewOf.set(crewed, { tag: 'DKNG', emblem: 12 });
      const id = await room(crewed, mode);
      expect((await join(crewless, id)).status).toBe(200);
      for (const viewer of [crewed, crewless]) {
        const v = (await read(viewer, id)).body.data;
        const seat = (u: string) => v.players.find((p: any) => p.player_id === pid.get(u));
        expect(seat(crewed)).toMatchObject({ crew_tag: 'DKNG', crew_emblem_id: 12, host: true });
        expect(seat(crewless)).toMatchObject({ crew_tag: null, crew_emblem_id: null, host: false });
      }
      expect((await leave(crewless, id)).body.data.left).toBe(true);
      expect((await leave(crewed, id)).body.data.left).toBe(true);
    }
  });

  it('countAttempt on the local Redis: parallel callers each get their own count; the limit-th starts the cooldown', async () => {
    const client = new Redis({
      host: process.env.REDIS_HOST!,
      port: Number(process.env.REDIS_PORT),
      username: process.env.REDIS_USERNAME,
      password: process.env.REDIS_PASSWORD,
      keyPrefix: 'driftgame:',
    });
    const redis = new RedisService(client, {} as SocketService);
    const key = `custom-room:pw:e2e:${Date.now()}`;
    try {
      const out = await Promise.all(
        Array.from({ length: 30 }, () => redis.countAttempt(key, 86_400_000, 5, 60_000)),
      );
      expect(out.map((o) => o.count).sort((a, b) => a - b)).toEqual(
        Array.from({ length: 30 }, (_, i) => i + 1),
      );
      const ttl = await redis.pttl(key);
      expect(ttl).toBeGreaterThan(50_000);
      expect(ttl).toBeLessThanOrEqual(60_000);
      const fresh = await redis.countAttempt(`${key}:b`, 86_400_000, 5, 60_000);
      expect(fresh.count).toBe(1);
      expect(fresh.ttlMs).toBeGreaterThan(60_000);
    } finally {
      await redis.del(key);
      await redis.del(`${key}:b`);
      client.disconnect();
    }
  });
});
