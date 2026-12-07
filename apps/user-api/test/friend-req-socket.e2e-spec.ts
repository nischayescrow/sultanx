/**
 * Friend-request socket delivery + durability matrix (local in-process).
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
import { E2eMongoCleanup } from './utils/mongo-cleanup';

function mongoIdFromJwt(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

type Session = {
  playerId: string;
  mongoId: string;
  accessToken: string;
  authId: string;
};

function waitForEvent<T>(
  socket: Socket,
  event: string,
  timeoutMs = 10000,
  predicate?: (payload: T) => boolean,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timeout waiting for "${event}" (${timeoutMs}ms)`));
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

function collectFor<T>(socket: Socket, event: string, ms: number): Promise<T[]> {
  const items: T[] = [];
  const handler = (payload: T) => items.push(payload);
  socket.on(event, handler);
  return new Promise((resolve) => {
    setTimeout(() => {
      socket.off(event, handler);
      resolve(items);
    }, ms);
  });
}

describe('Friend request socket delivery (e2e)', () => {
  let app: NestFastifyApplication;
  let baseUrl: string;
  let connection: Connection;
  let redis: RedisService;
  let cleanup: E2eMongoCleanup;

  async function guestLogin(authId: string): Promise<Session> {
    const res = await request(app.getHttpServer())
      .post('/auth/login/guest')
      .send({ auth_id: authId, primaryPlatform: 0 });

    if (res.status !== 200 || !res.body?.access_token) {
      throw new Error(`Guest login failed: ${res.status} ${JSON.stringify(res.body)}`);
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
    token: string,
    options?: { captureReceivedFromConnect?: boolean },
  ): Promise<{ socket: Socket; receivedOnConnect: unknown[] }> {
    const receivedOnConnect: unknown[] = [];
    const socket = io(`${baseUrl}/socket`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 15000,
    });

    if (options?.captureReceivedFromConnect) {
      socket.on('friend:request:received', (p) => receivedOnConnect.push(p));
    }

    const welcome = await waitForEvent<{ status?: number }>(socket, 'message', 15000);
    if (welcome?.status !== 202) {
      socket.close();
      throw new Error(`Socket welcome failed: ${JSON.stringify(welcome)}`);
    }

    // registerConnection replays pending requests asynchronously after 202
    await new Promise((r) => setTimeout(r, 800));
    return { socket, receivedOnConnect };
  }

  async function sendFriendRequest(
    senderSocket: Socket,
    receiverPlayerId: string,
  ): Promise<{ ack: { ok?: boolean; status?: number }; message?: { status?: number; message?: string } }> {
    const messageP = waitForEvent<{ status?: number; message?: string }>(
      senderSocket,
      'message',
      10000,
      (p) =>
        p?.status === 200 ||
        p?.status === 400 ||
        p?.status === 500 ||
        p?.status === 429,
    );

    let ack: { ok?: boolean; status?: number } = {};
    senderSocket.emit('friend:request:send', { receiver_id: receiverPlayerId }, (res) => {
      ack = res ?? {};
    });

    const message = await messageP;
    return { ack, message };
  }

  async function countPendingBetween(senderMongoId: string, receiverMongoId: string) {
    const docs = await connection.collection('friend-req').find({
      $or: [
        {
          senderId: new Types.ObjectId(senderMongoId),
          receiverId: new Types.ObjectId(receiverMongoId),
        },
        {
          senderId: new Types.ObjectId(receiverMongoId),
          receiverId: new Types.ObjectId(senderMongoId),
        },
      ],
      status: 0,
    }).toArray();
    return docs.length;
  }

  async function fetchPendingReceived(token: string) {
    const res = await request(app.getHttpServer())
      .get('/friend-req/friend/requests?type=received')
      .set('Authorization', `Bearer ${token}`);
    return { status: res.status, data: res.body?.data as unknown[] | undefined };
  }

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup(`fr-socket-${Date.now()}`);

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

    connection = app.get<Connection>(getConnectionToken());
    redis = app.get(RedisService);
  }, 120000);

  afterAll(async () => {
    try {
      const result = await cleanup.run(connection, redis);
      // eslint-disable-next-line no-console
      console.log(`[friend-req-socket cleanup] users=${result.users} docs=${result.docs}`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[friend-req-socket cleanup] failed', err);
    }
    await app.close();
  }, 120000);

  it('basic A->B live delivery: doc created + receiver gets socket event', async () => {
    const A = await guestLogin(cleanup.makeGuestAuthId('A'));
    const B = await guestLogin(cleanup.makeGuestAuthId('B'));
    const { socket: sockA } = await connectSocket(A.accessToken);
    const { socket: sockB } = await connectSocket(B.accessToken);

    const receivedP = waitForEvent(sockB, 'friend:request:received', 8000, (p: any) =>
      String(p?.request?.sender?.id) === A.playerId,
    );

    const { message, ack } = await sendFriendRequest(sockA, B.playerId);
    const received = await receivedP;
    const pendingCount = await countPendingBetween(A.mongoId, B.mongoId);

    expect(message?.status).toBe(200);
    expect(ack.ok).toBe(true);
    expect(received?.request?.id).toBeDefined();
    expect(pendingCount).toBe(1);

    sockA.close();
    sockB.close();
  }, 30000);

  it('concurrent fan-out: 5 receivers all get live events + docs', async () => {
    const sender = await guestLogin(cleanup.makeGuestAuthId('fanout-sender'));
    const receivers = await Promise.all(
      Array.from({ length: 5 }, (_, i) => guestLogin(cleanup.makeGuestAuthId(`fanout-r${i}`))),
    );

    const { socket: sockSender } = await connectSocket(sender.accessToken);
    const sockReceivers = await Promise.all(
      receivers.map((r) => connectSocket(r.accessToken).then((c) => c.socket)),
    );

    const waits = receivers.map((r, i) =>
      waitForEvent(sockReceivers[i], 'friend:request:received', 12000, (p: any) =>
        String(p?.request?.sender?.id) === sender.playerId,
      )
        .then(() => ({ playerId: r.playerId, ok: true }))
        .catch((e) => ({ playerId: r.playerId, ok: false, error: e.message })),
    );

    const results = await Promise.all(
      receivers.map((r) => sendFriendRequest(sockSender, r.playerId)),
    );
    const recvs = await Promise.all(waits);

    for (const r of results) {
      expect(r.message?.status).toBe(200);
    }
    for (const r of recvs) {
      expect(r.ok).toBe(true);
    }

    for (const r of receivers) {
      const count = await countPendingBetween(sender.mongoId, r.mongoId);
      expect(count).toBe(1);
    }

    sockSender.close();
    sockReceivers.forEach((s) => s.close());
  }, 60000);

  it('stress: 10 rapid sends to online receivers — no missed live delivery', async () => {
    const sender = await guestLogin(cleanup.makeGuestAuthId('stress-sender'));
    const receivers = await Promise.all(
      Array.from({ length: 10 }, (_, i) => guestLogin(cleanup.makeGuestAuthId(`stress-r${i}`))),
    );

    const { socket: sockSender } = await connectSocket(sender.accessToken);
    const sockReceivers = await Promise.all(
      receivers.map((r) => connectSocket(r.accessToken).then((c) => c.socket)),
    );

    const waits = receivers.map((r, i) =>
      waitForEvent(sockReceivers[i], 'friend:request:received', 15000, (p: any) =>
        String(p?.request?.sender?.id) === sender.playerId,
      )
        .then(() => ({ ok: true, playerId: r.playerId }))
        .catch((e) => ({ ok: false, playerId: r.playerId, error: e.message })),
    );

    const acks = await Promise.all(
      receivers.map((r) => sendFriendRequest(sockSender, r.playerId)),
    );
    const recvs = await Promise.all(waits);
    const missed = recvs.filter((r) => !r.ok);
    const ackFails = acks.filter((a) => a.message?.status !== 200);

    expect(ackFails.length).toBe(0);
    expect(missed.length).toBe(0);

    sockSender.close();
    sockReceivers.forEach((s) => s.close());
  }, 90000);

  it('empty room: doc created when receiver offline; replay on reconnect', async () => {
    const sender = await guestLogin(cleanup.makeGuestAuthId('offline-sender'));
    const receiver = await guestLogin(cleanup.makeGuestAuthId('offline-receiver'));
    const { socket: sockSender } = await connectSocket(sender.accessToken);

    const { message } = await sendFriendRequest(sockSender, receiver.playerId);
    expect(message?.status).toBe(200);

    const pendingBefore = await countPendingBetween(sender.mongoId, receiver.mongoId);
    expect(pendingBefore).toBe(1);

    const httpPending = await fetchPendingReceived(receiver.accessToken);
    expect(httpPending.status).toBe(200);
    expect(httpPending.data?.length).toBeGreaterThanOrEqual(1);

    const { socket: sockReceiver, receivedOnConnect } = await connectSocket(
      receiver.accessToken,
      { captureReceivedFromConnect: true },
    );

    const replayedOnConnect = receivedOnConnect.some(
      (p: any) => String(p?.request?.sender?.id) === sender.playerId,
    );

    expect(replayedOnConnect).toBe(true);

    sockSender.close();
    sockReceiver.close();
  }, 30000);

  it('disconnect race: doc durable even if live emit missed', async () => {
    const sender = await guestLogin(cleanup.makeGuestAuthId('race-sender'));
    const receiver = await guestLogin(cleanup.makeGuestAuthId('race-receiver'));
    const { socket: sockSender } = await connectSocket(sender.accessToken);
    const { socket: sockReceiver } = await connectSocket(receiver.accessToken);

    const collect = collectFor(sockReceiver, 'friend:request:received', 1500);
    setTimeout(() => sockReceiver.disconnect(), 50);

    const { message } = await sendFriendRequest(sockSender, receiver.playerId);
    const liveEvents = await collect;

    expect(message?.status).toBe(200);
    const pendingCount = await countPendingBetween(sender.mongoId, receiver.mongoId);
    expect(pendingCount).toBe(1);

    const { socket: sockReceiver2, receivedOnConnect } = await connectSocket(
      receiver.accessToken,
      { captureReceivedFromConnect: true },
    );

    const replay = receivedOnConnect.some(
      (p: any) => String(p?.request?.sender?.id) === sender.playerId,
    );

    expect(liveEvents.length === 0 || replay).toBe(true);
    expect(replay).toBe(true);

    sockSender.close();
    sockReceiver2.close();
  }, 30000);

  it('gateway ack ok:true even when business logic returns 400 (client confusion)', async () => {
    const A = await guestLogin(cleanup.makeGuestAuthId('dup-a'));
    const B = await guestLogin(cleanup.makeGuestAuthId('dup-b'));
    const { socket: sockA } = await connectSocket(A.accessToken);
    const { socket: sockB } = await connectSocket(B.accessToken);

    const first = await sendFriendRequest(sockA, B.playerId);
    expect(first.message?.status).toBe(200);

    const second = await sendFriendRequest(sockA, B.playerId);
    expect(second.message?.status).toBe(400);
    expect(second.ack.ok).toBe(false);
    expect(second.ack.status).toBe(400);

    const pendingCount = await countPendingBetween(A.mongoId, B.mongoId);
    expect(pendingCount).toBe(1);

    sockA.close();
    sockB.close();
  }, 30000);

  it('duplicate sends: unique index keeps a single pending doc', async () => {
    const A = await guestLogin(cleanup.makeGuestAuthId('race-dup-a'));
    const B = await guestLogin(cleanup.makeGuestAuthId('race-dup-b'));
    const { socket: sockA } = await connectSocket(A.accessToken);
    const { socket: sockB } = await connectSocket(B.accessToken);

    const results: Awaited<ReturnType<typeof sendFriendRequest>>[] = [];
    for (let i = 0; i < 5; i++) {
      results.push(await sendFriendRequest(sockA, B.playerId));
    }

    const statuses = results.map((r) => r.message?.status);
    const successCount = statuses.filter((s) => s === 200).length;
    const rejectCount = statuses.filter((s) => s === 400).length;

    const pendingCount = await countPendingBetween(A.mongoId, B.mongoId);

    expect(successCount).toBe(1);
    expect(rejectCount).toBe(4);
    expect(pendingCount).toBe(1);

    sockA.close();
    sockB.close();
  }, 30000);

  it('REGRESSION issue-2: every message 200 implies a PENDING doc exists (20 sequential sends)', async () => {
    const sender = await guestLogin(cleanup.makeGuestAuthId('reg2-sender'));
    const { socket: sockSender } = await connectSocket(sender.accessToken);

    for (let i = 0; i < 20; i++) {
      const receiver = await guestLogin(cleanup.makeGuestAuthId(`reg2-r${i}`));
      const { message, ack } = await sendFriendRequest(sockSender, receiver.playerId);

      expect(message?.status).toBe(200);
      expect(ack.ok).toBe(true);
      expect(ack.status).toBe(200);

      const pending = await countPendingBetween(sender.mongoId, receiver.mongoId);
      expect(pending).toBe(1);

      const http = await fetchPendingReceived(receiver.accessToken);
      expect(http.status).toBe(200);
      expect(http.data?.length).toBeGreaterThanOrEqual(1);
    }

    sockSender.close();
  }, 120000);

  it('REGRESSION issue-1: 15 online receivers all get live event when sender gets 200', async () => {
    const sender = await guestLogin(cleanup.makeGuestAuthId('reg1-sender'));
    const receivers = await Promise.all(
      Array.from({ length: 15 }, (_, i) => guestLogin(cleanup.makeGuestAuthId(`reg1-r${i}`))),
    );

    const { socket: sockSender } = await connectSocket(sender.accessToken);
    const connected = await Promise.all(
      receivers.map((r) => connectSocket(r.accessToken, { captureReceivedFromConnect: true })),
    );

    const outcomes: Array<{
      playerId: string;
      ackOk: boolean;
      messageStatus?: number;
      liveReceived: boolean;
      docCount: number;
    }> = [];

    for (let i = 0; i < receivers.length; i++) {
      const r = receivers[i];
      const { socket: sockR } = connected[i];

      const liveP = waitForEvent(sockR, 'friend:request:received', 10000, (p: any) =>
        String(p?.request?.sender?.id) === sender.playerId,
      )
        .then(() => true)
        .catch(() => false);

      const { message, ack } = await sendFriendRequest(sockSender, r.playerId);
      const liveReceived = await liveP;
      const docCount = await countPendingBetween(sender.mongoId, r.mongoId);

      outcomes.push({
        playerId: r.playerId,
        ackOk: ack.ok === true,
        messageStatus: message?.status,
        liveReceived,
        docCount,
      });

      sockR.close();
    }

    const misses = outcomes.filter(
      (o) => o.messageStatus === 200 && !o.liveReceived,
    );
    const noDoc = outcomes.filter((o) => o.messageStatus === 200 && o.docCount !== 1);

    expect(misses).toEqual([]);
    expect(noDoc).toEqual([]);
    expect(outcomes.every((o) => o.ackOk && o.messageStatus === 200)).toBe(true);

    sockSender.close();
  }, 120000);

  it('concurrent parallel duplicate sends: only one PENDING doc (race + unique index)', async () => {
    const A = await guestLogin(cleanup.makeGuestAuthId('par-dup-a'));
    const B = await guestLogin(cleanup.makeGuestAuthId('par-dup-b'));
    const { socket: sockA } = await connectSocket(A.accessToken);
    const { socket: sockB } = await connectSocket(B.accessToken);

    const messages: Array<{ status?: number }> = [];
    const onMessage = (payload: { status?: number }) => messages.push(payload);
    sockA.on('message', onMessage);

    await Promise.all(
      Array.from({ length: 8 }, () =>
        new Promise<void>((resolve) => {
          sockA.emit('friend:request:send', { receiver_id: B.playerId }, () => resolve());
        }),
      ),
    );

    await new Promise((r) => setTimeout(r, 3000));
    sockA.off('message', onMessage);

    const successCount = messages.filter((m) => m.status === 200).length;
    const rejectCount = messages.filter((m) => m.status === 400).length;
    const pendingCount = await countPendingBetween(A.mongoId, B.mongoId);

    expect(successCount).toBe(1);
    expect(rejectCount).toBe(7);
    expect(pendingCount).toBe(1);

    sockA.close();
    sockB.close();
  }, 30000);

  it('reverse pending: B sending to A after A asked makes them friends (M10 R9)', async () => {
    const A = await guestLogin(cleanup.makeGuestAuthId('rev-a'));
    const B = await guestLogin(cleanup.makeGuestAuthId('rev-b'));
    const { socket: sockA } = await connectSocket(A.accessToken);
    const { socket: sockB } = await connectSocket(B.accessToken);

    const first = await sendFriendRequest(sockA, B.playerId);
    expect(first.message?.status).toBe(200);

    const reverse = await sendFriendRequest(sockB, A.playerId);
    expect(reverse.message?.status).toBe(200);
    expect(reverse.ack.ok).toBe(true);

    // A's request was accepted in place: no pending row, one friendship.
    const pendingCount = await countPendingBetween(A.mongoId, B.mongoId);
    expect(pendingCount).toBe(0);
    const accepted = await connection.collection('friend-req').countDocuments({
      $or: [
        {
          senderId: new Types.ObjectId(A.mongoId),
          receiverId: new Types.ObjectId(B.mongoId),
        },
        {
          senderId: new Types.ObjectId(B.mongoId),
          receiverId: new Types.ObjectId(A.mongoId),
        },
      ],
      status: 1,
    });
    expect(accepted).toBe(1);

    sockA.close();
    sockB.close();
  }, 30000);
});
