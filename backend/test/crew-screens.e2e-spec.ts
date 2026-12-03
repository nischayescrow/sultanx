/**
 * Local in-process pass over every crew HTTP route and crew socket event.
 * Listens on an ephemeral port. Does not call a live or production host.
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
import { allowEmptyJsonBody } from '../src/common/fastify/allow-empty-json-body';
import { AppModule } from '../src/app.module';
import { RedisIoAdapter } from '../src/modules/socket/redis-io.adapter';
import { RedisService } from '../src/modules/redis/redis.service';
import { E2eMongoCleanup } from './utils/mongo-cleanup';
import Redis from 'ioredis';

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

function emitAck(
  socket: Socket,
  event: string,
  payload?: unknown,
): Promise<{ ok?: boolean; status?: number }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Ack timeout for "${event}"`)),
      12000,
    );
    const done = (res?: { ok?: boolean; status?: number }) => {
      clearTimeout(timer);
      resolve(res ?? {});
    };
    if (payload === undefined) socket.emit(event, done);
    else socket.emit(event, payload, done);
  });
}

describe('Crew screens (local e2e)', () => {
  let app: NestFastifyApplication;
  let redisIoAdapter: RedisIoAdapter;
  let baseUrl: string;
  let connection: Connection;
  let redis: RedisService;
  let cleanup: E2eMongoCleanup;
  const openSockets: Socket[] = [];

  function auth(token: string) {
    return { Authorization: `Bearer ${token}` };
  }

  async function guestLogin(authId: string): Promise<Session> {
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
      playerId: String(res.body.data?.id ?? ''),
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
    openSockets.push(socket);
    const welcome = await waitForEvent<{ status?: number }>(
      socket,
      'message',
      15000,
    );
    if (welcome?.status !== 202) {
      throw new Error(`Socket welcome failed: ${JSON.stringify(welcome)}`);
    }
    return socket;
  }

  async function deleteCrewDocs(): Promise<void> {
    const userObjectIds = cleanup
      .getUserIds()
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (userObjectIds.length === 0) return;

    const crews = await connection
      .collection('crews')
      .find({ leaderId: { $in: userObjectIds } }, { projection: { _id: 1 } })
      .toArray();
    const members = await connection
      .collection('crew-members')
      .find({ userId: { $in: userObjectIds } }, { projection: { crewId: 1 } })
      .toArray();
    const crewIds = [
      ...crews.map((row) => row._id),
      ...members.map((row) => row.crewId),
    ];
    if (crewIds.length === 0) return;

    await Promise.all([
      connection.collection('crews').deleteMany({ _id: { $in: crewIds } }),
      connection
        .collection('crew-members')
        .deleteMany({ crewId: { $in: crewIds } }),
      connection
        .collection('crew-join-requests')
        .deleteMany({ crewId: { $in: crewIds } }),
      connection
        .collection('crew-season-scores')
        .deleteMany({ crewId: { $in: crewIds } }),
    ]);
  }

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup(`crew-screens-${Date.now()}`);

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

    redisIoAdapter = new RedisIoAdapter(app);
    await redisIoAdapter.connectToRedis();
    const adapter = redisIoAdapter as unknown as {
      pubClient?: Redis;
      subClient?: Redis;
    };
    adapter.pubClient?.on('error', () => undefined);
    adapter.subClient?.on('error', () => undefined);
    app.useWebSocketAdapter(redisIoAdapter);

    await app.init();
    allowEmptyJsonBody(app.getHttpAdapter().getInstance());
    await app.getHttpAdapter().getInstance().ready();
    await app.listen(0, '127.0.0.1');

    const addr = app.getHttpServer().address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
    connection = app.get<Connection>(getConnectionToken());
    redis = app.get(RedisService);
  }, 120000);

  afterAll(async () => {
    for (const socket of openSockets) socket.close();
    try {
      await deleteCrewDocs();
      await cleanup.run(connection, redis);
    } catch (err) {
      console.error('[crew-screens cleanup] failed', err);
    }
    try {
      if (app) await app.close();
    } catch (err) {
      console.error('[crew-screens] app close', err);
    }
  }, 120000);

  it('covers every crew route and socket on the local app', async () => {
    const http = request(app.getHttpServer());
    const tag = Date.now().toString(36).toUpperCase().slice(-4);
    const crewName = `Crew ${tag}`;

    const leader = await guestLogin(cleanup.makeGuestAuthId('leader'));
    const joiner = await guestLogin(cleanup.makeGuestAuthId('joiner'));
    const invitee = await guestLogin(cleanup.makeGuestAuthId('invitee'));
    const rejector = await guestLogin(cleanup.makeGuestAuthId('rejector'));

    const unauth = await http.get('/crew/emblems');
    expect(unauth.status).toBe(401);

    const created = await http
      .post('/crew')
      .set(auth(leader.accessToken))
      .send({ name: crewName, tag, emblemId: 1, visibility: 0 });
    expect(created.status).toBe(201);
    const crewId = String(created.body.data.id);
    const crewCode = String(created.body.data.crewCode);
    expect(crewCode).toMatch(/^CR-\d{5}$/);
    expect(created.body.data.myRole).toBe(0);
    expect(created.body.data.members).toHaveLength(1);
    expect(created.body.data.emblemId).toBe(1);

    // M11: the caller's Crew emblems; every Crew starts with Rukn (R13).
    const emblems = await http
      .get('/crew/emblems')
      .set(auth(leader.accessToken));
    expect(emblems.status).toBe(200);
    expect(emblems.body.data.equippedId).toBe(1);
    expect(emblems.body.data.canChange).toBe(true);

    const duplicate = await http
      .post('/crew')
      .set(auth(joiner.accessToken))
      .send({ name: crewName, tag: 'ZZZ9', emblemId: 1, visibility: 0 });
    expect(duplicate.status).toBe(400);

    const detail = await http
      .get(`/crew/${crewId}`)
      .set(auth(leader.accessToken));
    expect(detail.status).toBe(200);
    expect(detail.body.data).toEqual(
      expect.objectContaining({
        id: crewId,
        name: crewName,
        tag,
        score: expect.any(Number),
        gapToAbove: expect.any(Number),
        contributors: expect.any(Array),
      }),
    );
    expect(detail.body.data.members[0].isMe).toBe(true);

    const board = await http
      .get('/crew/leaderboard')
      .set(auth(leader.accessToken));
    expect(board.status).toBe(200);
    expect(typeof board.body.data.season.seasonId).toBe('number');
    expect(typeof board.body.data.season.endDate).toBe('string');
    expect(board.body.data.maxMembers).toBe(30);
    expect(typeof board.body.data.rankedCrews).toBe('number');
    // M11: below 3 qualified members a crew is not listed (R11).
    const mine = board.body.data.rows.find(
      (row: { id: string }) => row.id === crewId,
    );
    expect(mine).toBeUndefined();

    const found = await http
      .get('/crew/search')
      .query({ q: tag })
      .set(auth(joiner.accessToken));
    expect(found.status).toBe(200);
    expect(
      found.body.data.rows.some((row: { id: string }) => row.id === crewId),
    ).toBe(true);

    const leaderSock = await connectSocket(leader.accessToken);
    const joinerSock = await connectSocket(joiner.accessToken);
    const inviteeSock = await connectSocket(invitee.accessToken);
    const rejectorSock = await connectSocket(rejector.accessToken);

    const requestedP = waitForEvent<{ requestId?: string }>(
      leaderSock,
      'crew:join:requested',
      12000,
    );
    const joinAck = await emitAck(joinerSock, 'crew:join:request', {
      crewId,
    });
    const requested = await requestedP;
    expect(joinAck).toEqual({ ok: true, status: 200 });
    expect(requested.requestId).toEqual(expect.any(String));

    const joinList = await http
      .get('/crew/join-requests')
      .set(auth(leader.accessToken));
    expect(joinList.status).toBe(200);
    expect(joinList.body.data.memberCount).toBe(1);
    expect(joinList.body.data.maxMembers).toBe(30);
    expect(joinList.body.data.spotsLeft).toBe(29);
    expect(joinList.body.data.requests[0]).toEqual(
      expect.objectContaining({
        id: requested.requestId,
        status: 0,
        playerId: joiner.playerId,
        first_name: expect.any(String),
        avatar_id: expect.any(Number),
        equipped_avatarFrame: expect.any(Number),
        equipped_nameFrame: expect.any(Number),
        rank_text: expect.any(String),
        rank_id: expect.any(Number),
        level: expect.any(Number),
      }),
    );
    expect(joinList.body.data.requests[0]).not.toHaveProperty('player');

    const memberBlocked = await http
      .get('/crew/join-requests')
      .set(auth(invitee.accessToken));
    expect(memberBlocked.status).toBe(403);

    const acceptAck = await emitAck(leaderSock, 'crew:join:respond', {
      requestId: requested.requestId,
      accept: true,
    });
    expect(acceptAck).toEqual({ ok: true, status: 200 });

    const afterJoin = await http
      .get(`/crew/${crewId}`)
      .set(auth(leader.accessToken));
    expect(afterJoin.body.data.memberCount).toBe(2);
    expect(afterJoin.body.data.members).toHaveLength(2);

    const joinerStaff = await http
      .get('/crew/join-requests')
      .set(auth(joiner.accessToken));
    expect(joinerStaff.status).toBe(403);

    const rejectRequestedP = waitForEvent<{ requestId?: string }>(
      leaderSock,
      'crew:join:requested',
      12000,
    );
    const rejectJoinAck = await emitAck(rejectorSock, 'crew:join:request', {
      crewId,
    });
    const rejectRequested = await rejectRequestedP;
    expect(rejectJoinAck).toEqual({ ok: true, status: 200 });
    const rejectAck = await emitAck(leaderSock, 'crew:join:respond', {
      requestId: rejectRequested.requestId,
      accept: false,
    });
    expect(rejectAck).toEqual({ ok: true, status: 200 });

    const friendReceivedP = waitForEvent<{ request?: { id?: string } }>(
      inviteeSock,
      'friend:request:received',
      12000,
    );
    const friendSendAck = await emitAck(leaderSock, 'friend:request:send', {
      receiver_id: invitee.playerId,
    });
    const friendReceived = await friendReceivedP;
    expect(friendSendAck.ok).toBe(true);
    const friendAcceptAck = await emitAck(
      inviteeSock,
      'friend:request:accept',
      { requestId: friendReceived.request?.id },
    );
    expect(friendAcceptAck.ok).toBe(true);

    const targets = await http
      .get('/crew/invite-targets')
      .query({ tab: 'friends' })
      .set(auth(leader.accessToken));
    expect(targets.status).toBe(200);
    const inviteRow = targets.body.data.find(
      (row: { playerId: string }) => row.playerId === invitee.playerId,
    );
    expect(inviteRow).toEqual(
      expect.objectContaining({
        playerId: invitee.playerId,
        inviteState: 0,
        crewTag: '',
        live_status: expect.any(Number),
      }),
    );

    const recent = await http
      .get('/crew/invite-targets')
      .query({ tab: 'recent' })
      .set(auth(leader.accessToken));
    expect(recent.status).toBe(200);
    expect(Array.isArray(recent.body.data)).toBe(true);

    const emptyInbox = await http
      .get('/crew/invites/received')
      .set(auth(invitee.accessToken));
    expect(emptyInbox.status).toBe(200);
    expect(emptyInbox.body.data).toEqual([]);

    const invitedP = waitForEvent<{ invitationId?: string }>(
      inviteeSock,
      'crew:invite:received',
      12000,
    );
    const inviteAck = await emitAck(leaderSock, 'crew:invite:send', {
      playerId: invitee.playerId,
    });
    const invited = await invitedP;
    expect(inviteAck).toEqual({ ok: true, status: 200 });

    const inbox = await http
      .get('/crew/invites/received')
      .set(auth(invitee.accessToken));
    expect(inbox.status).toBe(200);
    expect(inbox.body.data[0]).toEqual(
      expect.objectContaining({
        id: invited.invitationId,
        crewId,
        crewCode,
        crewName,
        tag,
        memberCount: expect.any(Number),
        maxMembers: 30,
      }),
    );
    expect(inbox.body.data[0]).not.toHaveProperty('status');

    const inviteAcceptAck = await emitAck(inviteeSock, 'crew:invite:respond', {
      requestId: invited.invitationId,
      accept: true,
    });
    expect(inviteAcceptAck).toEqual({ ok: true, status: 200 });

    const invitedTargets = await http
      .get('/crew/invite-targets')
      .query({ tab: 'friends' })
      .set(auth(leader.accessToken));
    const inCrew = invitedTargets.body.data.find(
      (row: { playerId: string }) => row.playerId === invitee.playerId,
    );
    expect(inCrew.inviteState).toBe(2);
    expect(inCrew.crewTag).toBe(tag);

    const renamed = `Rn ${tag}`;
    const patched = await http
      .patch(`/crew/${crewId}`)
      .set(auth(leader.accessToken))
      .send({ name: renamed });
    expect(patched.status).toBe(200);
    expect(patched.body.message).toEqual(expect.any(String));

    const promoted = await http
      .patch(`/crew/${crewId}`)
      .set(auth(leader.accessToken))
      .send({ playerId: joiner.playerId, memberAction: 0 });
    expect(promoted.status).toBe(200);

    const officerList = await http
      .get('/crew/join-requests')
      .set(auth(joiner.accessToken));
    expect(officerList.status).toBe(200);

    const snapshotP = waitForEvent<{ crewId?: string; members?: unknown[] }>(
      leaderSock,
      'crew:members:snapshot',
      12000,
    );
    const membersAck = await emitAck(leaderSock, 'crew:members:get');
    const snapshot = await snapshotP;
    expect(membersAck).toEqual({ ok: true });
    expect(snapshot.crewId).toBe(crewId);
    expect(Array.isArray(snapshot.members)).toBe(true);

    const memberDelete = await http
      .delete(`/crew/${crewId}`)
      .set(auth(joiner.accessToken))
      .set('Content-Type', 'application/json');
    expect(memberDelete.status).toBe(403);

    const privateTag = `${tag.slice(0, 3)}P`.slice(0, 4);
    const privateCrew = await http
      .post('/crew')
      .set(auth(rejector.accessToken))
      .send({
        name: `Priv ${privateTag}`,
        tag: privateTag,
        visibility: 1,
      });
    expect(privateCrew.status).toBe(201);
    const privateId = String(privateCrew.body.data.id);
    const privateCode = String(privateCrew.body.data.crewCode);

    const hidden = await http
      .get('/crew/search')
      .query({ q: `Priv ${privateTag}` })
      .set(auth(leader.accessToken));
    expect(
      hidden.body.data.rows.some((row: { id: string }) => row.id === privateId),
    ).toBe(false);

    const byCode = await http
      .get('/crew/search')
      .query({ q: privateCode.toLowerCase() })
      .set(auth(leader.accessToken));
    // Crew #7: a Private crew found by its exact Crew ID joins directly.
    expect(
      byCode.body.data.rows.find((row: { id: string }) => row.id === privateId)
        ?.joinState,
    ).toBe(3);

    // Crew #6 (Ashish 2026-12-03 round 2 #13): a Public crew found by its
    // Crew ID keeps 'Request to join'.
    const publicByCode = await http
      .get('/crew/search')
      .query({ q: crewCode })
      .set(auth(rejector.accessToken));
    expect(
      publicByCode.body.data.rows.find(
        (row: { id: string }) => row.id === crewId,
      )?.joinState,
    ).toBe(0);

    const privateDelete = await http
      .delete(`/crew/${privateId}`)
      .set(auth(rejector.accessToken));
    expect(privateDelete.status).toBe(200);
    expect(privateDelete.body.message).toEqual(expect.any(String));

    const notAlone = await http
      .delete(`/crew/${crewId}`)
      .set(auth(leader.accessToken))
      .set('Content-Type', 'application/json');
    expect(notAlone.status).toBe(400);

    for (const member of [joiner, invitee]) {
      const removed = await http
        .patch(`/crew/${crewId}`)
        .set(auth(leader.accessToken))
        .send({ playerId: member.playerId, memberAction: 2 });
      expect(removed.status).toBe(200);
    }

    const deleted = await http
      .delete(`/crew/${crewId}`)
      .set(auth(leader.accessToken))
      .set('Content-Type', 'application/json');
    expect(deleted.status).toBe(200);
    expect(deleted.body.message).toEqual(expect.any(String));

    const gone = await http
      .get(`/crew/${crewId}`)
      .set(auth(leader.accessToken));
    expect(gone.status).toBe(404);

    const [crewLeft, membersLeft, requestsLeft, scoresLeft] = await Promise.all(
      [
        connection.collection('crews').countDocuments({ _id: new Types.ObjectId(crewId) }),
        connection.collection('crew-members').countDocuments({
          crewId: new Types.ObjectId(crewId),
        }),
        connection.collection('crew-join-requests').countDocuments({
          crewId: new Types.ObjectId(crewId),
        }),
        connection.collection('crew-season-scores').countDocuments({
          crewId: new Types.ObjectId(crewId),
        }),
      ],
    );
    expect(crewLeft).toBe(0);
    expect(membersLeft).toBe(0);
    expect(requestsLeft).toBe(0);
    expect(scoresLeft).toBe(0);
  }, 120000);
});
