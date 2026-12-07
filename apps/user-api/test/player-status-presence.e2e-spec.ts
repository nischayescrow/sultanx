/**
 * player:status:set → friend:presence:changed fan-out (local in-process).
 * Verifies multiple online friends each receive the subject's live_status patch.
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
import { UserLiveStatus } from '../src/modules/user/schemas/user.schema';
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
};

type PresenceChanged = {
  version?: number;
  online?: boolean;
  friend?: { id?: string; live_status?: number };
  totalFriends?: number;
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

function collectFor<T>(
  socket: Socket,
  event: string,
  ms: number,
): Promise<T[]> {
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

describe('player:status:set presence fan-out (e2e)', () => {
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
    };
  }

  async function connectSocket(token: string): Promise<Socket> {
    const socket = io(`${baseUrl}/socket`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 15000,
    });

    const welcome = await waitForEvent<{ status?: number }>(
      socket,
      'message',
      15000,
    );
    if (welcome?.status !== 202) {
      socket.close();
      throw new Error(`Socket welcome failed: ${JSON.stringify(welcome)}`);
    }

    await new Promise((r) => setTimeout(r, 400));
    return socket;
  }

  async function becomeFriends(
    subject: Session,
    subjectSocket: Socket,
    friend: Session,
    friendSocket: Socket,
  ): Promise<void> {
    const receivedP = waitForEvent(
      friendSocket,
      'friend:request:received',
      10000,
      (p: any) => String(p?.request?.sender?.id) === subject.playerId,
    );

    await new Promise<void>((resolve, reject) => {
      subjectSocket.emit(
        'friend:request:send',
        { receiver_id: friend.playerId },
        (ack?: { ok?: boolean; status?: number }) => {
          if (ack?.ok === false) {
            reject(new Error(`friend:request:send failed: ${JSON.stringify(ack)}`));
            return;
          }
          resolve();
        },
      );
    });

    const received: any = await receivedP;
    const requestId = String(received?.request?.id ?? '');
    if (!requestId) {
      throw new Error(`Missing request id: ${JSON.stringify(received)}`);
    }

    await new Promise<void>((resolve, reject) => {
      friendSocket.emit(
        'friend:request:accept',
        { requestId },
        (ack?: { ok?: boolean }) => {
          if (ack && ack.ok === false) {
            reject(new Error(`friend:request:accept failed: ${JSON.stringify(ack)}`));
            return;
          }
          resolve();
        },
      );
    });

    // Drain friendship-accepted presence noise
    await new Promise((r) => setTimeout(r, 600));
  }

  async function setPlayerStatus(
    socket: Socket,
    liveStatus: UserLiveStatus,
    roomId?: string,
  ): Promise<{ ok?: boolean }> {
    const payload: { live_status: number; room_id?: string } = {
      live_status: liveStatus,
    };
    if (roomId !== undefined) payload.room_id = roomId;

    return new Promise((resolve) => {
      socket.emit('player:status:set', payload, (ack?: { ok?: boolean }) => {
        resolve(ack ?? {});
      });
    });
  }

  async function readLiveStatus(mongoId: string): Promise<number | undefined> {
    const doc = await connection.collection('users').findOne(
      { _id: new Types.ObjectId(mongoId) },
      { projection: { liveStatus: 1 } },
    );
    return doc?.liveStatus as number | undefined;
  }

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup(`player-status-${Date.now()}`);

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
      console.log(
        `[player-status-presence cleanup] users=${result.users} docs=${result.docs}`,
      );
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[player-status-presence cleanup] failed', err);
    }

    try {
      await app.close();
    } catch (err) {
      // ioredis may already be closed by Nest shutdown; ignore teardown races
      // eslint-disable-next-line no-console
      console.error('[player-status-presence] app.close', err);
    }
  }, 120000);

  it('all online friends receive live_status via friend:presence:changed', async () => {
    const subject = await guestLogin(cleanup.makeGuestAuthId('subj'));
    const friends = await Promise.all(
      Array.from({ length: 3 }, (_, i) =>
        guestLogin(cleanup.makeGuestAuthId(`friend${i}`)),
      ),
    );
    const stranger = await guestLogin(cleanup.makeGuestAuthId('stranger'));

    const subjectSocket = await connectSocket(subject.accessToken);
    const friendSockets = await Promise.all(
      friends.map((f) => connectSocket(f.accessToken)),
    );
    const strangerSocket = await connectSocket(stranger.accessToken);

    for (let i = 0; i < friends.length; i++) {
      await becomeFriends(
        subject,
        subjectSocket,
        friends[i],
        friendSockets[i],
      );
    }

    const targetStatus = UserLiveStatus.IN_PRIVATE_ROOM; // 3

    const friendWaits = friendSockets.map((sock, i) =>
      waitForEvent<PresenceChanged>(
        sock,
        'friend:presence:changed',
        12000,
        (p) =>
          String(p?.friend?.id) === subject.playerId &&
          p?.friend?.live_status === targetStatus,
      )
        .then((payload) => ({
          playerId: friends[i].playerId,
          ok: true as const,
          payload,
        }))
        .catch((e: Error) => ({
          playerId: friends[i].playerId,
          ok: false as const,
          error: e.message,
        })),
    );

    const strangerCollect = collectFor<PresenceChanged>(
      strangerSocket,
      'friend:presence:changed',
      2500,
    );

    const ack = await setPlayerStatus(
      subjectSocket,
      targetStatus,
      '2822',
    );
    expect(ack.ok).toBe(true);

    const results = await Promise.all(friendWaits);
    const strangerEvents = await strangerCollect;

    const misses = results.filter((r) => !r.ok);
    expect(misses).toEqual([]);

    for (const r of results) {
      if (!r.ok) continue;
      expect(r.payload.friend?.id).toBe(subject.playerId);
      expect(r.payload.friend?.live_status).toBe(targetStatus);
      expect(typeof r.payload.version).toBe('number');
    }

    const strangerHits = strangerEvents.filter(
      (p) =>
        String(p?.friend?.id) === subject.playerId &&
        p?.friend?.live_status === targetStatus,
    );
    expect(strangerHits).toEqual([]);

    const mongoStatus = await readLiveStatus(subject.mongoId);
    expect(mongoStatus).toBe(targetStatus);

    // Second status change — all friends should get IN_GAME (2)
    const inGame = UserLiveStatus.IN_GAME;
    const secondWaits = friendSockets.map((sock, i) =>
      waitForEvent<PresenceChanged>(
        sock,
        'friend:presence:changed',
        12000,
        (p) =>
          String(p?.friend?.id) === subject.playerId &&
          p?.friend?.live_status === inGame,
      )
        .then(() => ({ playerId: friends[i].playerId, ok: true as const }))
        .catch((e: Error) => ({
          playerId: friends[i].playerId,
          ok: false as const,
          error: e.message,
        })),
    );

    const ack2 = await setPlayerStatus(subjectSocket, inGame);
    expect(ack2.ok).toBe(true);

    const secondResults = await Promise.all(secondWaits);
    expect(secondResults.filter((r) => !r.ok)).toEqual([]);
    expect(await readLiveStatus(subject.mongoId)).toBe(inGame);

    subjectSocket.close();
    friendSockets.forEach((s) => s.close());
    strangerSocket.close();
  }, 120000);

  it('rejects OFFLINE and does not fan out to friends', async () => {
    const subject = await guestLogin(cleanup.makeGuestAuthId('off-subj'));
    const friend = await guestLogin(cleanup.makeGuestAuthId('off-friend'));

    const subjectSocket = await connectSocket(subject.accessToken);
    const friendSocket = await connectSocket(friend.accessToken);
    await becomeFriends(subject, subjectSocket, friend, friendSocket);

    const collect = collectFor<PresenceChanged>(
      friendSocket,
      'friend:presence:changed',
      2000,
    );

    const invalidMsgP = waitForEvent<{ status?: number; code?: string }>(
      subjectSocket,
      'message',
      5000,
      (p) => p?.status === 400 || p?.code === 'INVALID_SOCKET_PAYLOAD',
    );

    const badAck = await new Promise<{ ok?: boolean }>((resolve) => {
      subjectSocket.emit(
        'player:status:set',
        { live_status: UserLiveStatus.OFFLINE },
        (ack?: { ok?: boolean }) => resolve(ack ?? {}),
      );
    });

    const invalidMsg = await invalidMsgP;

    expect(badAck.ok).toBe(false);
    expect(invalidMsg?.status).toBe(400);

    const events = await collect;
    const offlinePatches = events.filter(
      (p) =>
        String(p?.friend?.id) === subject.playerId &&
        p?.friend?.live_status === UserLiveStatus.OFFLINE,
    );
    expect(offlinePatches).toEqual([]);

    subjectSocket.close();
    friendSocket.close();
  }, 60000);
});
