/**
 * Smoke every currently mounted Unity-facing HTTP route + every
 * @SubscribeMessage socket handler against a local in-process Nest app.
 *
 * Does NOT hit live/prod. Skips removed controllers and seed/admin-only routes.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=current-surface-smoke
 */
import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { RedisIoAdapter } from '../src/modules/socket/redis-io.adapter';
import { RedisService } from '../src/modules/redis/redis.service';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import {
  FindByUserGameMode,
  FindByUserRoomType,
  RoomType,
  UserStateGameMode,
  UserStateSeasons,
} from '../src/modules/match-player-data/schemas/match-players-data.schema';
import { MatchStatus } from '../src/modules/match-history/schemas/match-history.schema';
import { E2eMongoCleanup } from './utils/mongo-cleanup';

type Session = {
  userId: string;
  playerId: string;
  accessToken: string;
  refreshToken: string;
  authId: string;
};

type Row = {
  area: string;
  name: string;
  ok: boolean;
  status?: number;
  detail?: string;
};

const rows: Row[] = [];

function pass(area: string, name: string, status?: number) {
  rows.push({ area, name, ok: true, status });
}

function fail(area: string, name: string, detail: string, status?: number) {
  rows.push({ area, name, ok: false, status, detail: detail.slice(0, 200) });
}

function mongoIdFromJwt(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

function waitForEvent<T>(
  socket: Socket,
  event: string,
  timeoutMs = 12000,
  predicate?: (payload: T) => boolean,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timeout waiting for "${event}"`));
    }, timeoutMs);

    function onEvent(payload: T) {
      if (predicate && !predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, onEvent);
      resolve(payload);
    }

    socket.on(event, onEvent);
  });
}

function emitWithAck<T = { ok?: boolean; status?: number }>(
  socket: Socket,
  event: string,
  payload?: unknown,
  timeoutMs = 12000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for ack on "${event}"`)),
      timeoutMs,
    );
    socket.emit(event, payload ?? {}, (ack: T) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

function connectSocket(baseUrl: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(`${baseUrl}/socket`, {
      transports: ['websocket'],
      auth: { token },
      forceNew: true,
      reconnection: false,
      timeout: 10000,
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('Socket connect timeout'));
    }, 10000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('Current surface smoke — all APIs + socket events (local)', () => {
  let app: NestFastifyApplication;
  let baseUrl: string;
  let server: any;
  let connection: Connection;
  let redis: RedisService;
  let cleanup: E2eMongoCleanup;

  let a: Session;
  let b: Session;
  let sockA: Socket;
  let sockB: Socket;

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        stopAtFirstError: true,
        forbidNonWhitelisted: true,
        transform: true,
        whitelist: true,
      }),
    );

    const redisIoAdapter = new RedisIoAdapter(app);
    await redisIoAdapter.connectToRedis();
    app.useWebSocketAdapter(redisIoAdapter);

    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    await app.listen(0, '127.0.0.1');

    const addr = app.getHttpServer().address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
    server = app.getHttpServer();
    connection = app.get(getConnectionToken());
    redis = app.get(RedisService);

    const login = async (label: string): Promise<Session> => {
      const authId = cleanup.makeGuestAuthId(label);
      const res = await request(server)
        .post('/auth/login/guest')
        .send({ auth_id: authId, primaryPlatform: 0 });
      if (res.status !== 200) {
        throw new Error(`login ${label} ${res.status}: ${JSON.stringify(res.body)}`);
      }
      const data = res.body?.data ?? {};
      const userId = mongoIdFromJwt(res.body.access_token);
      cleanup.trackUser(userId);
      // Client profile `data.id` is the 10-digit playerId (matches socket DTOs).
      return {
        userId,
        playerId: String(data.id ?? data.playerId ?? data.player_id ?? ''),
        accessToken: res.body.access_token,
        refreshToken: res.body.refresh_token,
        authId,
      };
    };

    // Stagger to avoid auth throttle
    a = await login('smoke-a');
    await new Promise((r) => setTimeout(r, 300));
    b = await login('smoke-b');

    sockA = await connectSocket(baseUrl, a.accessToken);
    sockB = await connectSocket(baseUrl, b.accessToken);
  }, 180000);

  afterAll(async () => {
    // eslint-disable-next-line no-console
    console.log(
      '\n========== CURRENT SURFACE SMOKE REPORT ==========\n' +
        JSON.stringify(
          {
            passed: rows.filter((r) => r.ok).length,
            failed: rows.filter((r) => !r.ok).length,
            rows,
          },
          null,
          2,
        ) +
        '\n==================================================\n',
    );

    sockA?.close();
    sockB?.close();
    try {
      await cleanup.run(connection, redis);
    } catch {
      /* ignore cleanup races */
    }
    try {
      await app?.close();
    } catch {
      /* Redis may already be closed by Nest shutdown */
    }
  }, 120000);

  const auth = (s: Session) => ({ Authorization: `Bearer ${s.accessToken}` });

  async function expectOk(
    area: string,
    name: string,
    call: () => Promise<{ status: number; body: any }>,
    okStatuses: number[] = [200, 201],
  ) {
    try {
      const res = await call();
      if (okStatuses.includes(res.status)) {
        pass(area, name, res.status);
        return res;
      }
      fail(
        area,
        name,
        `status=${res.status} body=${JSON.stringify(res.body)}`,
        res.status,
      );
      return res;
    } catch (e) {
      fail(area, name, String((e as Error).message ?? e));
      return null;
    }
  }

  it('HTTP — public + auth + core Unity routes', async () => {
    await expectOk('HTTP', 'GET /health', async () =>
      request(server).get('/health'),
    );
    await expectOk('HTTP', 'GET /greet?lang=en', async () =>
      request(server).get('/greet').query({ lang: 'en' }),
    );

    await expectOk('HTTP', 'POST /auth/login/guest (already in beforeAll)', async () => ({
      status: 200,
      body: {},
    }));

    await expectOk('HTTP', 'GET /auth/refresh', async () =>
      request(server)
        .get('/auth/refresh')
        .set({ Authorization: `Bearer ${a.refreshToken}` }),
    );

    // Re-login A after refresh so later calls use a valid session if refresh rotated
    {
      const res = await request(server)
        .post('/auth/login/guest')
        .send({ auth_id: a.authId, primaryPlatform: 0 });
      if (res.status === 200) {
        a.accessToken = res.body.access_token;
        a.refreshToken = res.body.refresh_token;
        a.userId = mongoIdFromJwt(res.body.access_token);
        cleanup.trackUser(a.userId);
        pass('HTTP', 're-login guest A after refresh', 200);
      } else {
        fail('HTTP', 're-login guest A after refresh', JSON.stringify(res.body), res.status);
      }
      sockA.close();
      sockA = await connectSocket(baseUrl, a.accessToken);
    }

    await expectOk('HTTP', 'POST /auth/link/provider rejects empty', async () =>
      request(server).post('/auth/link/provider').set(auth(a)).send({}),
      [400],
    );

    await expectOk('HTTP', 'GET /user/find', async () =>
      request(server).get('/user/find').set(auth(a)),
    );
    await expectOk('HTTP', 'GET /user/search', async () =>
      request(server)
        .get('/user/search')
        .query({ text: 'Sm', page: 1, limit: 10 })
        .set(auth(a)),
    );
    await expectOk('HTTP', 'PATCH /user/update', async () =>
      request(server)
        .patch('/user/update')
        .set(auth(a))
        .send({ firstName: `Smoke${Date.now().toString(36).slice(-4)}` }),
    );

    await expectOk('HTTP', 'POST /game-open/create', async () =>
      request(server)
        .post('/game-open/create')
        .set(auth(a))
        .send({ user_id: a.userId, lastOpenedAt: new Date().toISOString() }),
    );

    const settings = await expectOk('HTTP', 'GET /game-setting/user', async () =>
      request(server).get('/game-setting/user').set(auth(a)),
    );
    const settingId =
      settings?.body?.data?._id ??
      settings?.body?.data?.id ??
      settings?.body?._id;
    if (settingId) {
      await expectOk('HTTP', 'PATCH /game-setting/update/:id', async () =>
        request(server)
          .patch(`/game-setting/update/${settingId}`)
          .set(auth(a))
          .send({}),
      );
    } else {
      fail('HTTP', 'PATCH /game-setting/update/:id', 'no setting id from GET');
    }

    await expectOk('HTTP', 'GET /feedback-question/findall', async () =>
      request(server).get('/feedback-question/findall').set(auth(a)),
    );

    const fq = await request(server)
      .get('/feedback-question/findall')
      .set(auth(a));
    const qid = fq.body?.data?.[0]?._id ?? fq.body?.[0]?._id;
    if (qid) {
      await expectOk('HTTP', 'POST /feedback/create', async () =>
        request(server)
          .post('/feedback/create')
          .set(auth(a))
          .send({ questionId: qid, answer: 'smoke' }),
      );
    } else {
      // still try minimal — may 400
      const res = await request(server)
        .post('/feedback/create')
        .set(auth(a))
        .send({ questionId: new Types.ObjectId().toHexString(), answer: 'x' });
      if ([200, 201, 400, 404].includes(res.status)) {
        pass('HTTP', `POST /feedback/create (status ${res.status})`, res.status);
      } else {
        fail('HTTP', 'POST /feedback/create', JSON.stringify(res.body), res.status);
      }
    }

    const modes = await expectOk('HTTP', 'GET /gamemode/findall', async () =>
      request(server).get('/gamemode/findall').set(auth(a)),
    );
    const gameModeId =
      modes?.body?.data?.[0]?._id ??
      modes?.body?.[0]?._id ??
      modes?.body?.data?.[0]?.id;

    await expectOk('HTTP', 'GET /leaderboard/table', async () =>
      request(server)
        .get('/leaderboard/table')
        .query({
          gameMode: String(gameModeId ?? new Types.ObjectId().toHexString()),
          period: 0,
          global: true,
        })
        .set(auth(a)),
      gameModeId ? [200] : [200, 400, 404],
    );

    await expectOk('HTTP', 'GET /friend-req/friends/status', async () =>
      request(server).get('/friend-req/friends/status').set(auth(a)),
    );
    await expectOk('HTTP', 'GET /friend-req/friend/requests?type=sent', async () =>
      request(server)
        .get('/friend-req/friend/requests')
        .query({ type: 'sent' })
        .set(auth(a)),
    );
    await expectOk(
      'HTTP',
      'GET /friend-req/friend/requests?type=received',
      async () =>
        request(server)
          .get('/friend-req/friend/requests')
          .query({ type: 'received' })
          .set(auth(a)),
    );

    await expectOk('HTTP', 'GET /recent-player/list', async () =>
      request(server).get('/recent-player/list').set(auth(a)),
    );

    await expectOk('HTTP', 'GET /playerlevel/findall', async () =>
      request(server).get('/playerlevel/findall').set(auth(a)),
    );

    await expectOk('HTTP', 'GET /inventory/user', async () =>
      request(server).get('/inventory/user').set(auth(a)),
    );
    await expectOk('HTTP', 'GET /inventory/profile/:playerId', async () =>
      request(server).get(`/inventory/profile/${a.playerId || a.userId}`).set(auth(a)),
    );
    await expectOk('HTTP', 'PATCH /inventory/user/update', async () =>
      request(server).patch('/inventory/user/update').set(auth(a)).send({}),
    );

    await expectOk('HTTP', 'GET /reward/daily-reward', async () =>
      request(server).get('/reward/daily-reward').set(auth(a)),
    );
    await expectOk('HTTP', 'GET /reward/reward-progress', async () =>
      request(server).get('/reward/reward-progress').set(auth(a)),
    );
    // claim may already be claimed → 200 or 400 both acceptable for smoke
    {
      const res = await request(server).get('/reward/claim').set(auth(a));
      if ([200, 400].includes(res.status)) {
        pass('HTTP', `GET /reward/claim (${res.status})`, res.status);
      } else {
        fail('HTTP', 'GET /reward/claim', JSON.stringify(res.body), res.status);
      }
    }

    await expectOk('HTTP', 'GET /missions/board', async () =>
      request(server).get('/missions/board').set(auth(a)),
    );
    await expectOk('HTTP', 'POST /missions/claim missing → 404', async () =>
      request(server).post('/missions/claim').set(auth(a)).send({}),
      [400, 404],
    );

    await expectOk('HTTP', 'GET /challenge/all', async () =>
      request(server).get('/challenge/all').set(auth(a)),
    );

    await expectOk('HTTP', 'GET /player-rank-state/user', async () =>
      request(server).get('/player-rank-state/user').set(auth(a)),
    );

    await expectOk('HTTP', 'GET /achievement-progress/user', async () =>
      request(server).get('/achievement-progress/user').set(auth(a)),
    );

    await expectOk('HTTP', 'GET /level-progress/user/popup', async () =>
      request(server).get('/level-progress/user/popup').set(auth(a)),
    );

    await expectOk('HTTP', 'GET /store/list?assetType=character', async () =>
      request(server)
        .get('/store/list')
        .query({ assetType: AssetType.CHARACTER })
        .set(auth(a)),
    );
    await expectOk('HTTP', 'GET /store/list missing assetType → 400', async () =>
      request(server).get('/store/list').set(auth(a)),
      [400],
    );

    // Match history create + find + update (participant)
    if (gameModeId) {
      const roomId = `smoke-room-${Date.now()}`;
      const created = await expectOk('HTTP', 'POST /match-history/create', async () =>
        request(server)
          .post('/match-history/create')
          .set(auth(a))
          .send({
            room_id: roomId,
            room_type: RoomType.ONLINE_ROOM,
            game_mode: String(gameModeId),
            started_at: new Date().toISOString(),
          }),
        [200, 201],
      );
      const matchId =
        created?.body?.match_id ??
        created?.body?.data?.match_id ??
        created?.body?.data?._id ??
        created?.body?.data?.id ??
        created?.body?._id ??
        created?.body?.id;

      if (matchId) {
        await expectOk('HTTP', 'GET /match-history/find/:id', async () =>
          request(server).get(`/match-history/find/${matchId}`).set(auth(a)),
        );
        await expectOk('HTTP', 'GET /match-history/room/:id', async () =>
          request(server).get(`/match-history/room/${roomId}`).set(auth(a)),
        );
        await expectOk('HTTP', 'PATCH /match-history/update/:id', async () =>
          request(server)
            .patch(`/match-history/update/${matchId}`)
            .set(auth(a))
            .send({ status: MatchStatus.COMPLETED, ended_at: new Date().toISOString() }),
        );
        await expectOk(
          'HTTP',
          'PATCH /match-history/update/:id as non-participant → 403',
          async () =>
            request(server)
              .patch(`/match-history/update/${matchId}`)
              .set(auth(b))
              .send({ status: MatchStatus.COMPLETED }),
          [403],
        );

        await expectOk('HTTP', 'GET /match-player-data/scoreboard', async () =>
          request(server)
            .get('/match-player-data/scoreboard')
            .query({ match_id: matchId })
            .set(auth(a)),
        );
      } else {
        fail('HTTP', 'match-history id', 'create did not return id');
      }
    } else {
      fail('HTTP', 'match-history flow', 'no gameModeId from gamemode/findall');
    }

    await expectOk('HTTP', 'GET /match-player-data/user', async () =>
      request(server)
        .get('/match-player-data/user')
        .query({
          room_type: FindByUserRoomType.ONLINE,
          game_mode: FindByUserGameMode.ELIMINATE,
        })
        .set(auth(a)),
    );
    await expectOk('HTTP', 'GET /match-player-data/user-stats', async () =>
      request(server)
        .get('/match-player-data/user-stats')
        .query({
          game_mode: UserStateGameMode.ELIMINATE,
          season: UserStateSeasons.ALL,
        })
        .set(auth(a)),
    );

    // logout last for a disposable token check
    await expectOk('HTTP', 'GET /auth/logout', async () =>
      request(server).get('/auth/logout').set(auth(a)),
    );
    await expectOk('HTTP', 'GET /user/find after logout → 401', async () =>
      request(server).get('/user/find').set(auth(a)),
      [401],
    );

    // Re-auth A for socket section
    const re = await request(server)
      .post('/auth/login/guest')
      .send({ auth_id: a.authId, primaryPlatform: 0 });
    expect(re.status).toBe(200);
    a.accessToken = re.body.access_token;
    a.refreshToken = re.body.refresh_token;
    a.userId = mongoIdFromJwt(re.body.access_token);
    cleanup.trackUser(a.userId);
    sockA.close();
    sockA = await connectSocket(baseUrl, a.accessToken);
  }, 300000);

  it('Socket — all SubscribeMessage handlers + key outbound events', async () => {
    // undermaintainance:get-status
    {
      const ack = await emitWithAck(sockA, 'undermaintainance:get-status', {
        version: '1',
      });
      if ((ack as any)?.ok === true) {
        pass('SOCKET', 'undermaintainance:get-status ack', 200);
      } else {
        fail('SOCKET', 'undermaintainance:get-status', JSON.stringify(ack));
      }
    }

    // friend:online:get
    {
      const snapP = waitForEvent(sockA, 'friend:online:snapshot', 10000).catch(
        () => null,
      );
      const ack = await emitWithAck(sockA, 'friend:online:get', {});
      const snap = await snapP;
      if ((ack as any)?.ok !== false || snap) {
        pass('SOCKET', 'friend:online:get', (ack as any)?.status ?? 200);
      } else {
        fail('SOCKET', 'friend:online:get', JSON.stringify(ack));
      }
    }

    // friend:request:send A -> B, then accept
    let abRequestId = '';
    {
      const receivedP = waitForEvent<{ request?: { id?: string } }>(
        sockB,
        'friend:request:received',
        12000,
      ).catch((e) => e);
      const ack = await emitWithAck(sockA, 'friend:request:send', {
        receiver_id: b.playerId,
      });
      const received = await receivedP;
      if ((ack as any)?.ok === true) {
        pass('SOCKET', 'friend:request:send ack', (ack as any).status);
      } else {
        fail('SOCKET', 'friend:request:send ack', JSON.stringify(ack));
      }
      if (received && !(received instanceof Error) && (received as any).request?.id) {
        abRequestId = String((received as any).request.id);
        pass('SOCKET', 'friend:request:received on B', 200);
      } else {
        fail(
          'SOCKET',
          'friend:request:received on B',
          String((received as Error)?.message ?? JSON.stringify(received)),
        );
      }
    }

    if (abRequestId) {
      const ack = await emitWithAck(sockB, 'friend:request:accept', {
        requestId: abRequestId,
      });
      if ((ack as any)?.ok === true) {
        pass('SOCKET', 'friend:request:accept', 200);
      } else {
        fail('SOCKET', 'friend:request:accept', JSON.stringify(ack));
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    // room:invite:send (friends now)
    {
      const inviteP = waitForEvent<{ invite?: { id?: string } }>(
        sockB,
        'room:invite:received',
        12000,
      ).catch((e) => e);
      const ack = await emitWithAck(sockA, 'room:invite:send', {
        receiver_id: b.playerId,
        room_id: `smoke-inv-${Date.now()}`,
        mode_type: 0,
        max_players: 8,
        has_password: false,
      });
      const invite = await inviteP;
      if ((ack as any)?.ok === true) {
        pass('SOCKET', 'room:invite:send (friend allowed)', (ack as any).status);
      } else {
        fail('SOCKET', 'room:invite:send', JSON.stringify(ack));
      }
      if (invite && !(invite instanceof Error) && (invite as any).invite?.id) {
        pass('SOCKET', 'room:invite:received on B', 200);
        const respondAck = await emitWithAck(sockB, 'room:invite:respond', {
          invite_id: String((invite as any).invite.id),
          accepted: true,
        });
        if ((respondAck as any)?.ok === true) {
          pass('SOCKET', 'room:invite:respond accept', 200);
        } else {
          fail('SOCKET', 'room:invite:respond', JSON.stringify(respondAck));
        }
      } else {
        fail(
          'SOCKET',
          'room:invite:received on B',
          String((invite as Error)?.message ?? JSON.stringify(invite)),
        );
      }
    }

    // INVITE_NOT_ALLOWED with stranger C
    {
      await new Promise((r) => setTimeout(r, 300));
      const authId = cleanup.makeGuestAuthId('smoke-c');
      const res = await request(server)
        .post('/auth/login/guest')
        .send({ auth_id: authId, primaryPlatform: 0 });
      if (res.status === 200) {
        const cUserId = mongoIdFromJwt(res.body.access_token);
        cleanup.trackUser(cUserId);
        const cPlayerId = String(res.body?.data?.id ?? '');
        const msgP = waitForEvent(
          sockA,
          'message',
          8000,
          (p: any) => p?.code === 'INVITE_NOT_ALLOWED' || p?.status === 403,
        ).catch(() => null);
        const ack = await emitWithAck(sockA, 'room:invite:send', {
          receiver_id: cPlayerId,
          room_id: `smoke-deny-${Date.now()}`,
          mode_type: 0,
          max_players: 8,
          has_password: false,
        });
        const msg = await msgP;
        if (
          (ack as any)?.status === 403 ||
          msg?.code === 'INVITE_NOT_ALLOWED' ||
          msg?.status === 403
        ) {
          pass('SOCKET', 'room:invite:send stranger → INVITE_NOT_ALLOWED', 403);
        } else {
          fail(
            'SOCKET',
            'room:invite:send stranger → INVITE_NOT_ALLOWED',
            `ack=${JSON.stringify(ack)} msg=${JSON.stringify(msg)}`,
          );
        }
      } else {
        fail('SOCKET', 'create stranger C for invite deny', JSON.stringify(res.body));
      }
    }

    // player:status:set (ONLINE = 1)
    {
      const ack = await emitWithAck(sockA, 'player:status:set', {
        live_status: 1,
      });
      if ((ack as any)?.ok === true) {
        pass('SOCKET', 'player:status:set', 200);
      } else {
        fail('SOCKET', 'player:status:set', JSON.stringify(ack));
      }
    }

    // friend:request:reject on a fresh pair
    {
      await new Promise((r) => setTimeout(r, 400));
      const login = async (label: string) => {
        const authId = cleanup.makeGuestAuthId(label);
        const res = await request(server)
          .post('/auth/login/guest')
          .send({ auth_id: authId, primaryPlatform: 0 });
        const userId = mongoIdFromJwt(res.body.access_token);
        cleanup.trackUser(userId);
        return {
          userId,
          playerId: String(res.body?.data?.id ?? ''),
          accessToken: res.body.access_token as string,
        };
      };
      const d = await login('smoke-d');
      await new Promise((r) => setTimeout(r, 250));
      const e = await login('smoke-e');
      const sockD = await connectSocket(baseUrl, d.accessToken);
      const sockE = await connectSocket(baseUrl, e.accessToken);
      try {
        const recvP = waitForEvent<{ request?: { id?: string } }>(
          sockE,
          'friend:request:received',
          10000,
        );
        await emitWithAck(sockD, 'friend:request:send', {
          receiver_id: e.playerId,
        });
        const recv = await recvP;
        const rejectAck = await emitWithAck(sockE, 'friend:request:reject', {
          requestId: String(recv.request!.id),
        });
        if ((rejectAck as any)?.ok === true) {
          pass('SOCKET', 'friend:request:reject', 200);
        } else {
          fail('SOCKET', 'friend:request:reject', JSON.stringify(rejectAck));
        }
      } catch (err) {
        fail('SOCKET', 'friend:request:reject flow', String((err as Error).message));
      } finally {
        sockD.close();
        sockE.close();
      }
    }

    // Assert overall: zero failures in SOCKET/HTTP rows collected above
    const failed = rows.filter((r) => !r.ok);
    expect(failed).toEqual([]);
  }, 300000);
});
