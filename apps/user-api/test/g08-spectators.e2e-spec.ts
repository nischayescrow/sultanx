/**
 * G08 Custom Room spectators (Replay & Spectator #6–10, SOC-09 / SOC-19,
 * HUD-24) on the G05 harness. G05 notes:
 *
 * G05 Custom Rooms over HTTP against the development Mongo: the real
 * custom-room + match controllers, services and repositories on the lean
 * match app (`x-test-user` auth). Remote config, mode gate, friends, recent
 * players, blocks, profiles and the socket are stubbed. Covers Room System
 * R7–R26/R33, Friend R30/R31, Lobby Config R6, Drift Club R16, and the custom
 * match ticket (zero progression). Random user ids; their rooms and matches
 * are deleted afterwards.
 */
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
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
import { createMatchE2eApp, matchClient } from './utils/match-e2e-app';

const T0 = new Date('2026-10-29T10:00:00.000Z');
const SEC = 1000;

describe('G08 custom room spectators (e2e)', () => {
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
    countAttempt: async (
      k: string,
      windowMs: number,
      limit: number,
      cooldownMs: number,
    ) => {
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
    crew_tag: null,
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
          useValue: {
            get: async (key: string) => (key === 'lobby' ? lobby : null),
          },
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
      const body = {
        statusCode: blocked.status,
        code: blocked.code,
        message: 'off',
      };
      throw blocked.status === 503
        ? new ServiceUnavailableException(body)
        : new ConflictException(body);
    };
    gate.availability = async (code: GameModeCode) =>
      availabilityOf(code, lobby);
  });

  afterAll(async () => {
    await h.conn.model(CustomRoom.name).deleteMany({
      'members.userId': { $in: h.users },
    });
    await h.conn
      .model(CustomRoom.name)
      .deleteMany({ hostId: { $in: h.users } });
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
    const p = String(
      7_000_000_000 + (Date.now() % 1_000_000) * 100 + ++seq,
    ).slice(0, 10);
    pid.set(id, p);
    byPid.set(p, id);
    live.set(id, UserLiveStatus.ONLINE);
    return id;
  };
  const befriend = (a: string, b: string) => {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      if (!friends.has(x)) friends.set(x, new Set());
      friends.get(x)!.add(y);
    }
  };

  async function req(
    method: 'GET' | 'POST',
    u: string,
    url: string,
    payload?: object,
  ) {
    const res = await h.app.inject({
      method,
      url,
      payload,
      headers: { 'x-test-user': u },
    });
    return { status: res.statusCode, body: res.json() };
  }
  const create = (
    u: string,
    mode = 'elimination',
    visibility = 'public',
    password?: string,
  ) =>
    req('POST', u, '/custom-rooms', {
      mode,
      visibility,
      ...(password ? { password } : {}),
    });
  const join = (u: string, id: string, password?: string) =>
    req('POST', u, `/custom-rooms/${id}/join`, password ? { password } : {});
  const read = (u: string, id: string) => req('GET', u, `/custom-rooms/${id}`);
  const start = (u: string, id: string) =>
    req('POST', u, `/custom-rooms/${id}/start`);
  const leave = (u: string, id: string) =>
    req('POST', u, `/custom-rooms/${id}/leave`);

  async function room(
    host: string,
    mode = 'elimination',
    visibility = 'public',
    password?: string,
  ) {
    const r = await create(host, mode, visibility, password);
    expect(r.status).toBe(201);
    return r.body.data.room_id as string;
  }
  async function filled(mode: string, n: number, visibility = 'public') {
    const users = Array.from({ length: n }, user);
    const id = await room(
      users[0],
      mode,
      visibility,
      visibility === 'private' ? 'SAQR77' : undefined,
    );
    for (const u of users.slice(1)) {
      const j = await join(
        u,
        id,
        visibility === 'private' ? 'SAQR77' : undefined,
      );
      expect(j.status).toBe(200);
    }
    return { id, users };
  }

  const spectate = (u: string, id: string) =>
    req('POST', u, `/custom-rooms/${id}/spectate`);
  const unwatch = (u: string, id: string) =>
    req('POST', u, `/custom-rooms/${id}/spectate/leave`);
  const ended = (u: string, reason: string, roomId?: string) =>
    pushes.some(
      (p) =>
        p.userId === u &&
        p.event === 'custom-room:spectate:ended' &&
        p.payload.reason === reason &&
        (!roomId || p.payload.room_id === roomId),
    );

  /** A full Elimination room, started and live (countdown over). */
  async function liveRoom() {
    const r = await filled('elimination', 5);
    expect((await start(r.users[0], r.id)).status).toBe(200);
    at(h.clock.value.getTime() - T0.getTime() + 6 * SEC);
    const v = (await read(r.users[0], r.id)).body.data;
    expect(v.state).toBe('live');
    return { ...r, session: v.fusion_session as string };
  }

  it('spectate: friends of any player only, running match only, own slots, no ticket (Replay #6–8)', async () => {
    const { id, users, session } = await liveRoom();
    const stranger = user();
    const s0 = await spectate(stranger, id);
    expect(s0.status).toBe(403);
    expect(s0.body.code).toBe('NOT_FRIEND');

    const fan = user();
    befriend(users[3], fan); // a friend of any player, not the host (#7)
    const s1 = await spectate(fan, id);
    expect(s1.status).toBe(200);
    expect(s1.body.data).toMatchObject({
      state: 'live',
      fusion_session: session,
      is_host: false,
      spectators: { count: 1, cap: 5, me: true },
    });
    expect(s1.body.data.players).toHaveLength(5); // separate from player slots (#10)
    expect(s1.body.data.players.some((p: any) => p.me)).toBe(false);
    expect((await read(users[0], id)).body.data.spectators).toEqual({
      count: 1,
      cap: 5,
      me: false,
    });
    expect(
      pushes.some(
        (p) => p.userId === users[0] && p.payload?.event === 'spectator',
      ),
    ).toBe(true);
    expect((await spectate(fan, id)).body.data.spectators.count).toBe(1); // idempotent

    // #8 non-playing member: no match ticket for a spectator.
    const c = matchClient(h);
    const t = await c.call(
      'POST',
      '/matches/tickets',
      fan,
      c.ticketBody({
        mode: 'elimination',
        room_kind: 'custom',
        room_code: id,
        fusion_session: session,
      }),
    );
    expect(t.status).toBe(403);
    expect(t.body.code).toBe('NOT_MEMBER');

    // a player of the room cannot also watch it
    expect((await spectate(users[1], id)).body.code).toBe('ALREADY_PLAYER');
  });

  it('spectate: a lobby (no match running) cannot be watched; private rooms can, by friends (Replay #6–7)', async () => {
    const host = user();
    const id = await room(host, 'drift_duel');
    const fan = user();
    befriend(host, fan);
    const w = await spectate(fan, id);
    expect(w.status).toBe(409);
    expect(w.body.code).toBe('ROOM_NOT_LIVE');

    const p = await filled('drift_duel', 2, 'private');
    befriend(p.users[1], fan);
    expect((await start(p.users[0], p.id)).status).toBe(200); // the countdown counts as running
    const s = await spectate(fan, p.id);
    expect(s.status).toBe(200);
    expect(s.body.data).toMatchObject({ state: 'starting', password: null });
  });

  it('spectate: a Drift Club room cannot be watched; its friend row is Join, never Spectate (Replay #6, GDD 2026-11-05)', async () => {
    const host = user();
    const id = await room(host, 'drift_club');
    expect((await start(host, id)).body.data.state).toBe('live');
    const fan = user();
    befriend(host, fan);
    const w = await spectate(fan, id);
    expect(w.status).toBe(409);
    expect(w.body.code).toBe('ROOM_NOT_SPECTATABLE');
    const rows = (await req('GET', fan, '/custom-rooms/friends')).body.data;
    expect(rows).toContainEqual(
      expect.objectContaining({ room_id: id, action: 'join' }),
    );
    expect(
      rows.some((r: any) => r.room_id === id && r.action === 'spectate'),
    ).toBe(false);
  });

  it('spectate: cap 5 per room (Replay #10, SOC-19b full); leave frees a slot', async () => {
    const { id, users } = await liveRoom();
    const fans = Array.from({ length: 6 }, user);
    for (const f of fans) befriend(users[0], f);
    for (const f of fans.slice(0, 5))
      expect((await spectate(f, id)).status).toBe(200);
    const sixth = await spectate(fans[5], id);
    expect(sixth.status).toBe(409);
    expect(sixth.body).toMatchObject({
      code: 'SPECTATORS_FULL',
      cap: 5,
      room_id: id,
    });
    expect((await read(users[0], id)).body.data.spectators.count).toBe(5);

    expect((await unwatch(fans[0], id)).body.data).toEqual({ left: true });
    expect(ended(fans[0], 'left', id)).toBe(true);
    expect((await spectate(fans[5], id)).status).toBe(200);
    expect((await unwatch(fans[0], id)).body.data).toEqual({ left: false });
  });

  it('spectate: parallel joins for the last slot take exactly one (Replay #10)', async () => {
    const { id, users } = await liveRoom();
    const fans = Array.from({ length: 9 }, user);
    for (const f of fans) befriend(users[2], f);
    for (const f of fans.slice(0, 4))
      expect((await spectate(f, id)).status).toBe(200);
    const race = await Promise.all(fans.slice(4).map((f) => spectate(f, id)));
    expect(race.filter((r) => r.status === 200)).toHaveLength(1);
    expect(
      race
        .filter((r) => r.status !== 200)
        .every((r) => ['SPECTATORS_FULL', 'ROOM_BUSY'].includes(r.body.code)),
    ).toBe(true);
    expect((await read(users[0], id)).body.data.spectators.count).toBe(5);
  });

  it('spectate: one room at a time; creating a room ends the watch; a player cannot watch elsewhere (R11)', async () => {
    const a = await liveRoom();
    const b = await liveRoom();
    const fan = user();
    befriend(a.users[0], fan);
    befriend(b.users[0], fan);
    expect((await spectate(fan, a.id)).status).toBe(200);
    expect((await spectate(fan, b.id)).status).toBe(200);
    expect((await read(a.users[0], a.id)).body.data.spectators.count).toBe(0);
    expect(ended(fan, 'left', a.id)).toBe(true);
    expect((await read(b.users[0], b.id)).body.data.spectators.count).toBe(1);

    const own = await create(fan, 'drift_duel');
    expect(own.status).toBe(201);
    expect((await read(b.users[0], b.id)).body.data.spectators.count).toBe(0);
    const busy = await spectate(fan, b.id);
    expect(busy.status).toBe(409);
    expect(busy.body.code).toBe('ALREADY_IN_ROOM');
  });

  it('spectate: the watch lapses when silent and ends with the match (back to the lobby)', async () => {
    const { id, users, session } = await liveRoom();
    const fan = user();
    const quiet = user();
    befriend(users[0], fan);
    befriend(users[0], quiet);
    expect((await spectate(fan, id)).status).toBe(200);
    expect((await spectate(quiet, id)).status).toBe(200);

    // the fan reads the room every 10 s; the quiet one never does → dropped after 60 s
    const from = h.clock.value.getTime() - T0.getTime();
    await advance(from + 80 * SEC, id, fan);
    expect((await read(fan, id)).body.data.spectators).toEqual({
      count: 1,
      cap: 5,
      me: true,
    });
    expect(ended(quiet, 'silent', id)).toBe(true);

    const c = matchClient(h);
    const t = await c.ticket(users[0], {
      mode: 'elimination',
      room_kind: 'custom',
      room_code: id,
      fusion_session: session,
    });
    await h.matches.updateOne(
      { _id: t.claims.match_id },
      { $set: { status: MatchStatus.SETTLED } },
    );
    const back = (await read(users[0], id)).body.data;
    expect(back).toMatchObject({
      state: 'waiting',
      spectators: { count: 0, cap: 5, me: false },
    });
    expect(ended(fan, 'match_over', id)).toBe(true);
    expect((await spectate(fan, id)).body.code).toBe('ROOM_NOT_LIVE');
  });

  it('friend rows: Join (friend waiting in a public room) / Spectate (friend in a running match); spectate by Player ID (SOC-09, Friend R31)', async () => {
    const me = user();
    const waitHost = user();
    const pub = await room(waitHost, 'drift_duel');
    befriend(waitHost, me);
    const { id, users } = await liveRoom();
    befriend(users[1], me);
    const privHost = user();
    const priv = await room(privHost, 'drift_duel', 'private', 'SAQR77');
    befriend(privHost, me);

    const rows = (await req('GET', me, '/custom-rooms/friends')).body.data;
    expect(rows).toContainEqual(
      expect.objectContaining({
        player_id: pid.get(waitHost),
        room_id: pub,
        action: 'join',
      }),
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        player_id: pid.get(users[1]),
        room_id: id,
        action: 'spectate',
        state: 'live',
        spectators: { count: 0, cap: 5 },
      }),
    );
    expect(rows.map((r: any) => r.room_id)).not.toContain(priv); // private lobby: password / invite only

    const s = await req('POST', me, '/custom-rooms/friends/spectate', {
      player_id: pid.get(users[1]),
    });
    expect(s.status).toBe(200);
    expect(s.body.data).toMatchObject({
      room_id: id,
      spectators: { count: 1, me: true },
    });
    const none = await req('POST', me, '/custom-rooms/friends/spectate', {
      player_id: '7999999999',
    });
    expect(none.body.code).toBe('PLAYER_NOT_FOUND');
  });

  it('a Captain the host removed cannot watch that room', async () => {
    const host = user();
    const id = await room(host, 'drift_duel');
    const out = user();
    expect((await join(out, id)).status).toBe(200);
    expect(
      (
        await req('POST', host, `/custom-rooms/${id}/kick`, {
          player_id: pid.get(out),
        })
      ).status,
    ).toBe(200);
    expect((await join(user(), id)).status).toBe(200);
    befriend(host, out);
    expect((await start(host, id)).status).toBe(200);
    expect((await spectate(out, id)).body.code).toBe('KICKED');
  });
});
