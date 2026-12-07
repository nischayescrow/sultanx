/**
 * Repro: online → admin block/revoke (offline) → unblock → login again.
 * Checks whether liveStatus becomes ONLINE after re-login (+ optional socket).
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
import { AuthService } from '../src/modules/auth/auth.service';
import {
  UserAccStatus,
  UserLiveStatus,
} from '../src/modules/user/schemas/user.schema';
import { E2eMongoCleanup } from './utils/mongo-cleanup';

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

describe('liveStatus after block → unblock → re-login (e2e)', () => {
  let app: NestFastifyApplication;
  let baseUrl: string;
  let connection: Connection;
  let redis: RedisService;
  let authService: AuthService;
  let cleanup: E2eMongoCleanup;

  async function guestLogin(authId: string): Promise<{
    mongoId: string;
    accessToken: string;
    liveStatusFromLogin: number | undefined;
  }> {
    const res = await request(app.getHttpServer())
      .post('/auth/login/guest')
      .send({ auth_id: authId, primaryPlatform: 0 });

    if (res.status !== 200 || !res.body?.access_token) {
      throw new Error(
        `Guest login failed: ${res.status} ${JSON.stringify(res.body)}`,
      );
    }

    const mongoId = mongoIdFromJwt(res.body.access_token);
    cleanup.trackUser(mongoId);

    return {
      mongoId,
      accessToken: res.body.access_token,
      liveStatusFromLogin: res.body?.data?.live_status,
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

    // registerConnection persists ONLINE asynchronously
    await new Promise((r) => setTimeout(r, 800));
    return socket;
  }

  async function readLiveStatus(mongoId: string): Promise<number | undefined> {
    const doc = await connection.collection('users').findOne(
      { _id: new Types.ObjectId(mongoId) },
      { projection: { liveStatus: 1, accStatus: 1 } },
    );
    return doc?.liveStatus as number | undefined;
  }

  async function setAccStatus(
    mongoId: string,
    accStatus: UserAccStatus,
  ): Promise<void> {
    await connection.collection('users').updateOne(
      { _id: new Types.ObjectId(mongoId) },
      { $set: { accStatus } },
    );
    // Mirror admin write: drop stale user caches so login sees new accStatus
    await Promise.all([
      redis.del(`userData:${mongoId}:canonical`),
      redis.delPattern(`userData:${mongoId}:full:*`),
      redis.delPattern(`userData:${mongoId}:user:*`),
    ]);
  }

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup(`live-status-block-${Date.now()}`);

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
    authService = app.get(AuthService);
  }, 120000);

  afterAll(async () => {
    try {
      await cleanup.run(connection, redis);
    } catch (err) {
      console.error('[live-status-block-relogin cleanup] failed', err);
    }
    await app.close();
  });

  it.each([1, 2, 3])(
    'run #%s: revoke while online → re-login sets ONLINE (before socket)',
    async (run) => {
      const authId = cleanup.makeGuestAuthId(`r${run}`);
      const first = await guestLogin(authId);

      const socket = await connectSocket(first.accessToken);
      expect(await readLiveStatus(first.mongoId)).toBe(UserLiveStatus.ONLINE);

      // Admin block path: kick session/socket first (while still ACTIVE), then block
      await authService.revokeSession(first.mongoId);
      socket.close();
      await setAccStatus(first.mongoId, UserAccStatus.BLOCKED);

      await new Promise((r) => setTimeout(r, 500));
      expect(await readLiveStatus(first.mongoId)).toBe(UserLiveStatus.OFFLINE);

      // Blocked login must fail
      const blockedLogin = await request(app.getHttpServer())
        .post('/auth/login/guest')
        .send({ auth_id: authId, primaryPlatform: 0 });
      expect(blockedLogin.status).toBeGreaterThanOrEqual(400);

      // Unblock + login again (HTTP only)
      await setAccStatus(first.mongoId, UserAccStatus.ACTIVE);
      const second = await guestLogin(authId);
      expect(second.mongoId).toBe(first.mongoId);

      // Bug was: login left liveStatus OFFLINE until socket; createSession now sets ONLINE
      expect(second.liveStatusFromLogin).toBe(UserLiveStatus.ONLINE);
      expect(await readLiveStatus(second.mongoId)).toBe(UserLiveStatus.ONLINE);

      // Socket reconnect should set ONLINE again
      const socket2 = await connectSocket(second.accessToken);
      expect(await readLiveStatus(second.mongoId)).toBe(UserLiveStatus.ONLINE);

      // Profile fetch after socket should also show online
      const me = await request(app.getHttpServer())
        .get('/user/find')
        .set('Authorization', `Bearer ${second.accessToken}`);
      expect(me.status).toBe(200);
      expect(me.body?.data?.live_status).toBe(UserLiveStatus.ONLINE);

      socket2.close();
    },
    60000,
  );

  it('revoke without prior socket: login sets ONLINE', async () => {
    const authId = cleanup.makeGuestAuthId('nosocket');
    const first = await guestLogin(authId);
    expect(await readLiveStatus(first.mongoId)).toBe(UserLiveStatus.ONLINE);

    await authService.revokeSession(first.mongoId);
    expect(await readLiveStatus(first.mongoId)).toBe(UserLiveStatus.OFFLINE);

    const second = await guestLogin(authId);

    expect(second.liveStatusFromLogin).toBe(UserLiveStatus.ONLINE);
    expect(await readLiveStatus(second.mongoId)).toBe(UserLiveStatus.ONLINE);
  });
});
