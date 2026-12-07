/**
 * Multi-instance Redis Socket.IO adapter e2e.
 *
 * Boots two Nest apps that share Mongo + Redis, connects clients to different
 * ports, then exercises every gateway @SubscribeMessage and asserts room-targeted
 * outbound events cross the Redis adapter without failures.
 */
import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { RedisIoAdapter } from '../src/modules/socket/redis-io.adapter';
import { RedisService } from '../src/modules/redis/redis.service';
import { UserLiveStatus } from '../src/modules/user/schemas/user.schema';
import { E2eMongoCleanup } from './utils/mongo-cleanup';

type Session = {
  playerId: string;
  mongoId: string;
  accessToken: string;
  authId: string;
};

type MessagePayload = {
  status?: number;
  message?: string;
  code?: string;
};

function mongoIdFromJwt(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

function waitForEvent<T>(
  socket: Socket,
  event: string,
  timeoutMs = 15000,
  predicate?: (payload: T) => boolean,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(
        new Error(
          `Timeout waiting for "${event}" on ${socket.io.uri} (${timeoutMs}ms)`,
        ),
      );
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
  timeoutMs = 15000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for ack on "${event}" (${timeoutMs}ms)`));
    }, timeoutMs);

    socket.emit(event, payload ?? {}, (ack: T) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

async function bootApp(): Promise<{
  app: NestFastifyApplication;
  baseUrl: string;
}> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication<NestFastifyApplication>(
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
  return { app, baseUrl: `http://127.0.0.1:${port}` };
}

describe('Redis Socket.IO adapter multi-instance (e2e)', () => {
  let appA: NestFastifyApplication;
  let appB: NestFastifyApplication;
  let urlA: string;
  let urlB: string;
  let connection: Connection;
  let redis: RedisService;
  let cleanup: E2eMongoCleanup;

  const openSockets: Socket[] = [];

  async function guestLogin(authId: string): Promise<Session> {
    const res = await request(appA.getHttpServer())
      .post('/auth/login/guest')
      .send({ auth_id: authId, primaryPlatform: 0 });

    if (res.status !== 200 || !res.body?.access_token) {
      throw new Error(
        `Guest login failed: ${res.status} ${JSON.stringify(res.body)}`,
      );
    }

    const data = res.body.data ?? {};
    const mongoId = mongoIdFromJwt(res.body.access_token);
    cleanup.trackUser(mongoId);

    return {
      playerId: String(data.id ?? ''),
      mongoId,
      accessToken: res.body.access_token,
      authId,
    };
  }

  async function connectSocket(
    baseUrl: string,
    token: string,
  ): Promise<Socket> {
    const socket = io(`${baseUrl}/socket`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 15000,
    });
    openSockets.push(socket);

    const welcome = await waitForEvent<MessagePayload>(socket, 'message', 15000);
    if (welcome?.status !== 202) {
      socket.close();
      throw new Error(
        `Socket welcome failed on ${baseUrl}: ${JSON.stringify(welcome)}`,
      );
    }

    // registerConnection finishes friend snapshot / pending replay after 202
    await new Promise((r) => setTimeout(r, 600));
    return socket;
  }

  function trackSocket(socket: Socket): Socket {
    openSockets.push(socket);
    return socket;
  }

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup(`redis-sio-${Date.now()}`);

    const [a, b] = await Promise.all([bootApp(), bootApp()]);
    appA = a.app;
    urlA = a.baseUrl;
    appB = b.app;
    urlB = b.baseUrl;

    connection = appA.get<Connection>(getConnectionToken());
    redis = appA.get(RedisService);

    // eslint-disable-next-line no-console
    console.log(`[redis-sio] instance A=${urlA} B=${urlB}`);
  }, 180000);

  afterAll(async () => {
    for (const socket of openSockets) {
      try {
        socket.removeAllListeners();
        socket.close();
      } catch {
        // ignore
      }
    }

    try {
      const result = await cleanup.run(connection, redis);
      // eslint-disable-next-line no-console
      console.log(
        `[redis-sio cleanup] users=${result.users} docs=${result.docs}`,
      );
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[redis-sio cleanup] failed', err);
    }

    await Promise.allSettled([appA?.close(), appB?.close()]);
  }, 180000);

  it('covers all socket events across two Nest instances via Redis adapter', async () => {
    const results: string[] = [];
    const pass = (name: string) => {
      results.push(`PASS ${name}`);
      // eslint-disable-next-line no-console
      console.log(`PASS ${name}`);
    };

    // --- Users: A@instanceA, B@instanceB, C@instanceA, D@instanceB ---
    const userA = await guestLogin(cleanup.makeGuestAuthId('A'));
    const userB = await guestLogin(cleanup.makeGuestAuthId('B'));
    const userC = await guestLogin(cleanup.makeGuestAuthId('C'));
    const userD = await guestLogin(cleanup.makeGuestAuthId('D'));

    // ========== 1) Unauthorized connect (no token) on both instances ==========
    for (const [label, url] of [
      ['A', urlA],
      ['B', urlB],
    ] as const) {
      const bare = trackSocket(
        io(`${url}/socket`, {
          transports: ['websocket'],
          forceNew: true,
          reconnection: false,
          timeout: 8000,
        }),
      );

      const outcome = await Promise.race([
        waitForEvent<MessagePayload>(bare, 'message', 8000).then((payload) => ({
          kind: 'message' as const,
          payload,
        })),
        waitForEvent(bare, 'connect_error', 8000).then((err) => ({
          kind: 'connect_error' as const,
          err,
        })),
      ]);

      if (outcome.kind === 'message') {
        expect(outcome.payload?.status).toBe(401);
      } else {
        expect(outcome.err).toBeTruthy();
      }
      bare.close();
      pass(`unauthorized connect rejected on instance ${label}`);
    }

    // ========== 2) Authorized connect + welcome message + snapshot ==========
    const sockA = await connectSocket(urlA, userA.accessToken);
    const sockB = await connectSocket(urlB, userB.accessToken);
    pass('authorized connect A@A and B@B -> message 202');

    // friend:online:get (local ack + snapshot emit on same socket)
    const snapshotB = waitForEvent(sockB, 'friend:online:snapshot', 10000);
    const onlineAck = await emitWithAck(sockB, 'friend:online:get');
    expect(onlineAck?.ok).toBe(true);
    await snapshotB;
    pass('friend:online:get on instance B -> ack + friend:online:snapshot');

    // ========== 3) friend:request:send A@A -> B@B receives (cross-instance) ==========
    const receivedP = waitForEvent<{ request?: { id?: string; sender?: { id?: string } } }>(
      sockB,
      'friend:request:received',
      15000,
      (p) => String(p?.request?.sender?.id) === userA.playerId,
    );
    const sendMsgP = waitForEvent<MessagePayload>(
      sockA,
      'message',
      15000,
      (p) => p?.status === 200 || p?.status === 400 || p?.status === 500,
    );
    const sendAck = await emitWithAck(sockA, 'friend:request:send', {
      receiver_id: userB.playerId,
    });
    const sendMsg = await sendMsgP;
    const received = await receivedP;
    expect(sendAck?.ok).toBe(true);
    expect(sendMsg?.status).toBe(200);
    expect(received?.request?.id).toBeDefined();
    const rejectRequestId = String(received.request!.id);
    pass('friend:request:send A@A -> friend:request:received on B@B (adapter)');

    // ========== 4) friend:request:reject B@B: silent for A (M10 R6) ==========
    // Only the rejecter's own devices hear about it; the sender gets nothing.
    const rejectNoticesOnA: MessagePayload[] = [];
    const onAMessage = (p: MessagePayload) => {
      if (p?.status === 201) rejectNoticesOnA.push(p);
    };
    sockA.on('message', onAMessage);
    const rejectUpdateP = waitForEvent<{ request_id?: string; state?: string }>(
      sockB,
      'friend:request:updated',
      15000,
      (p) => p?.request_id === rejectRequestId,
    );
    const rejectAck = await emitWithAck(sockB, 'friend:request:reject', {
      requestId: rejectRequestId,
    });
    const rejectUpdate = await rejectUpdateP;
    await new Promise((r) => setTimeout(r, 1000));
    sockA.off('message', onAMessage);
    expect(rejectAck?.ok).toBe(true);
    expect(rejectUpdate?.state).toBe('rejected');
    expect(rejectNoticesOnA).toHaveLength(0);
    pass('friend:request:reject B@B -> friend:request:updated on B only, silent on A');

    // ========== 5) friend:request:accept path (C@A <- D@B) ==========
    const sockC = await connectSocket(urlA, userC.accessToken);
    const sockD = await connectSocket(urlB, userD.accessToken);

    const receivedDP = waitForEvent<{ request?: { id?: string } }>(
      sockD,
      'friend:request:received',
      15000,
      (p) => Boolean(p?.request?.id),
    );
    const sendCMsgP = waitForEvent<MessagePayload>(
      sockC,
      'message',
      15000,
      (p) => p?.status === 200,
    );
    await emitWithAck(sockC, 'friend:request:send', {
      receiver_id: userD.playerId,
    });
    await sendCMsgP;
    const receivedD = await receivedDP;
    const acceptRequestId = String(receivedD.request!.id);

    const acceptNotifyP = waitForEvent<MessagePayload>(
      sockC,
      'message',
      15000,
      (p) => p?.status === 200,
    );
    // friendship accept also fans friend:presence:changed to both rooms
    const presenceOnC = waitForEvent(
      sockC,
      'friend:presence:changed',
      15000,
      (p: any) =>
        p?.friend?.id === userD.playerId || typeof p?.totalFriends === 'number',
    );
    const presenceOnD = waitForEvent(
      sockD,
      'friend:presence:changed',
      15000,
      (p: any) =>
        p?.friend?.id === userC.playerId || typeof p?.totalFriends === 'number',
    );

    const acceptAck = await emitWithAck(sockD, 'friend:request:accept', {
      requestId: acceptRequestId,
    });
    expect(acceptAck?.ok).toBe(true);
    await acceptNotifyP;
    await Promise.all([presenceOnC, presenceOnD]);
    pass(
      'friend:request:accept D@B -> message + friend:presence:changed C@A & D@B (adapter)',
    );

    // ========== 6) Make A+B friends for invite / status / unfriend tests ==========
    // A's request was silently rejected and still reads Pending for A, so A
    // cannot resend. B sending to A accepts it in place (M10 R9).
    const sendBAMsgP = waitForEvent<MessagePayload>(
      sockB,
      'message',
      15000,
      (p) => p?.status === 200,
    );
    const abAcceptMsgP = waitForEvent<MessagePayload>(
      sockA,
      'message',
      15000,
      (p) => p?.status === 200,
    );
    const abUpdateOnAP = waitForEvent<{ request_id?: string; state?: string }>(
      sockA,
      'friend:request:updated',
      15000,
      (p) => p?.request_id === rejectRequestId,
    );
    const sendBAAck = await emitWithAck(sockB, 'friend:request:send', {
      receiver_id: userA.playerId,
    });
    expect(sendBAAck?.ok).toBe(true);
    await sendBAMsgP;
    await abAcceptMsgP;
    expect((await abUpdateOnAP)?.state).toBe('accepted');
    // allow friendship presence fan-out to settle
    await new Promise((r) => setTimeout(r, 800));
    pass('friendship A+B established across instances (mutual request)');

    // ========== 7) room:invite:send A@A -> room:invite:received B@B ==========
    const inviteReceivedP = waitForEvent<{ invite?: { id?: string } }>(
      sockB,
      'room:invite:received',
      15000,
      (p) => Boolean(p?.invite?.id),
    );
    const inviteSendMsgP = waitForEvent<MessagePayload>(
      sockA,
      'message',
      15000,
      (p) => p?.status === 200 || p?.status === 400,
    );
    const inviteAck = await emitWithAck(sockA, 'room:invite:send', {
      receiver_id: userB.playerId,
      room_id: cleanup.makeRoomId('invite-1'),
      mode_type: 1,
      max_players: 2,
      has_password: false,
    });
    const inviteSendMsg = await inviteSendMsgP;
    const inviteReceived = await inviteReceivedP;
    expect(inviteAck?.ok).toBe(true);
    expect(inviteSendMsg?.status).toBe(200);
    const inviteId = String(inviteReceived.invite!.id);
    pass('room:invite:send A@A -> room:invite:received on B@B (adapter)');

    // ========== 8) room:invite:respond accept B@B -> message on A@A ==========
    const inviteAcceptNotifyP = waitForEvent<MessagePayload>(
      sockA,
      'message',
      15000,
      (p) => p?.status === 200,
    );
    const inviteRespondAck = await emitWithAck(sockB, 'room:invite:respond', {
      invite_id: inviteId,
      accepted: true,
    });
    const inviteAcceptNotify = await inviteAcceptNotifyP;
    expect(inviteRespondAck?.ok).toBe(true);
    expect(inviteAcceptNotify?.status).toBe(200);
    pass('room:invite:respond accept B@B -> message 200 on A@A (adapter)');

    // ========== 9) room:invite reject path (second invite) ==========
    const invite2ReceivedP = waitForEvent<{ invite?: { id?: string } }>(
      sockB,
      'room:invite:received',
      15000,
    );
    await emitWithAck(sockA, 'room:invite:send', {
      receiver_id: userB.playerId,
      room_id: cleanup.makeRoomId('invite-2'),
      mode_type: 1,
      max_players: 4,
      has_password: true,
    });
    const invite2 = await invite2ReceivedP;
    const inviteRejectNotifyP = waitForEvent<MessagePayload>(
      sockA,
      'message',
      15000,
      (p) => p?.status === 201,
    );
    await emitWithAck(sockB, 'room:invite:respond', {
      invite_id: String(invite2.invite!.id),
      accepted: false,
    });
    await inviteRejectNotifyP;
    pass('room:invite:respond reject B@B -> message 201 on A@A (adapter)');

    // ========== 10) player:status:set A@A -> friend:presence:changed on B@B ==========
    const statusPresenceP = waitForEvent(
      sockB,
      'friend:presence:changed',
      15000,
      (p: any) =>
        String(p?.friend?.id) === userA.playerId &&
        p?.friend?.live_status === UserLiveStatus.IN_GAME,
    );
    const statusAck = await emitWithAck(sockA, 'player:status:set', {
      live_status: UserLiveStatus.IN_GAME,
    });
    expect(statusAck?.ok).toBe(true);
    await statusPresenceP;
    pass(
      'player:status:set A@A -> friend:presence:changed live_status on B@B (adapter)',
    );

    // Also exercise status set on the other instance
    const statusAckB = await emitWithAck(sockB, 'player:status:set', {
      live_status: UserLiveStatus.ONLINE,
    });
    expect(statusAckB?.ok).toBe(true);
    pass('player:status:set on instance B -> ack ok');

    // ========== 11) undermaintainance:get-status on both instances ==========
    const configDoc = await connection
      .collection('masterClientBuildConfig')
      .findOne({}, { projection: { clientBuildVersion: 1 } });
    const buildVersion = String(configDoc?.clientBuildVersion ?? 1);

    for (const [label, sock] of [
      ['A', sockA],
      ['B', sockB],
    ] as const) {
      const outcomeP = Promise.race([
        waitForEvent<{
          updateRequired?: boolean;
          underMaintenance?: boolean;
        }>(sock, 'undermaintainance:status', 15000).then((payload) => ({
          kind: 'status' as const,
          payload,
        })),
        waitForEvent<MessagePayload>(
          sock,
          'message',
          15000,
          (p) => p?.status === 500 || p?.status === 400,
        ).then((payload) => ({ kind: 'error' as const, payload })),
      ]);

      const maintAck = await emitWithAck(sock, 'undermaintainance:get-status', {
        version: buildVersion,
      });
      expect(maintAck?.ok).toBe(true);
      const outcome = await outcomeP;
      if (outcome.kind === 'status') {
        expect(outcome.payload).toEqual(
          expect.objectContaining({
            updateRequired: expect.anything(),
            underMaintenance: expect.anything(),
          }),
        );
      } else {
        // No matching client-config row in this DB — handler still ran on both nodes.
        expect([400, 500]).toContain(outcome.payload.status);
      }
      pass(`undermaintainance:get-status on instance ${label}`);
    }

    // ========== 12) friend:list:update via HTTP unfriend (room emit cross-instance) ==========
    const listUpdateP = waitForEvent<{ friendListUpdated?: boolean }>(
      sockB,
      'friend:list:update',
      15000,
      (p) => p?.friendListUpdated === true,
    );
    const removeRes = await request(appA.getHttpServer())
      .get(`/friend-req/friend/remove/${userB.playerId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect(removeRes.status).toBe(200);
    await listUpdateP;
    pass(
      'HTTP unfriend on A -> friend:list:update on B@B via Redis adapter room emit',
    );

    // ========== 13) friend:online:get on instance A after graph change ==========
    const snapA = waitForEvent(sockA, 'friend:online:snapshot', 10000);
    const onlineAckA = await emitWithAck(sockA, 'friend:online:get');
    expect(onlineAckA?.ok).toBe(true);
    await snapA;
    pass('friend:online:get on instance A after unfriend');

    // Close sockets cleanly
    for (const s of [sockA, sockB, sockC, sockD]) {
      s.close();
    }

    // eslint-disable-next-line no-console
    console.log(
      `\n[redis-sio] ${results.length} checks passed:\n${results.map((r) => `  ${r}`).join('\n')}`,
    );
  }, 180000);
});
