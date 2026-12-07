/**
 * M11 Crew + Crew Chat (stage B) against the development Mongo and Redis:
 * - create (Rukn only, name filter) → invite → join → Leader leave blocked →
 *   disband blocked with members → transfer → old Leader leaves;
 * - a 2-member Crew is not listed on the season board (Crew System R11);
 * - Crew Chat: send → masked for everyone → 2 s rate limit → history;
 *   Block hides both ways (Chat System R16); text with keyboard emoji
 *   passes unchanged, a sticker is refused (Chat System #3, #14), an old
 *   sticker row is still read back;
 * - M12 carry-in: account deletion clears join requests and membership;
 *   a Leader alone is disbanded; the last member leaving disbands (the chat
 *   text stays for report review, Chat System R18).
 * Guests are `pc2_m11-*`; their crews, chat rows and users are removed after.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m11-crew --testPathIgnorePatterns=prod-live-api
 */
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module';
import { allowEmptyJsonBody } from '../src/common/fastify/allow-empty-json-body';
import { RedisIoAdapter } from '../src/modules/socket/redis-io.adapter';
import { RedisService } from '../src/modules/redis/redis.service';
import { UserService } from '../src/modules/user/user.service';
import { E2eMongoCleanup } from './utils/mongo-cleanup';
import { mongoIdFromAccessToken } from './utils/e2e-harness';

type Session = { playerId: string; mongoId: string; token: string };
type Ack = {
  ok?: boolean;
  status?: number;
  code?: string;
  clientId?: string | null;
  message?: unknown;
};
type ChatView = {
  id: string;
  text: string | null;
  isMe: boolean;
  sender: { id: string; role: number | null } | null;
};

const LEADER = 0;
const MAKE_LEADER = 1;
const REMOVE = 2;

function waitFor<T>(socket: Socket, event: string, ms = 12000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, on);
      reject(new Error(`Timeout waiting for "${event}"`));
    }, ms);
    function on(payload: T) {
      clearTimeout(timer);
      socket.off(event, on);
      resolve(payload);
    }
    socket.on(event, on);
  });
}

function collect<T>(socket: Socket, event: string, ms: number): Promise<T[]> {
  const got: T[] = [];
  const on = (payload: T) => got.push(payload);
  socket.on(event, on);
  return new Promise((resolve) =>
    setTimeout(() => {
      socket.off(event, on);
      resolve(got);
    }, ms),
  );
}

function emitAck(
  socket: Socket,
  event: string,
  payload: unknown,
): Promise<Ack> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Ack timeout for "${event}"`)),
      12000,
    );
    socket.emit(event, payload, (res?: Ack) => {
      clearTimeout(timer);
      resolve(res ?? {});
    });
  });
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('M11 Crew + Crew Chat (e2e)', () => {
  let app: NestFastifyApplication;
  let baseUrl: string;
  let db: Connection;
  let redis: RedisService;
  let cleanup: E2eMongoCleanup;
  const sockets: Socket[] = [];
  const crewIds = new Set<string>();

  let L: Session; // creates the crew, hands it over, leaves
  let J: Session; // joins by request, becomes Leader
  let I: Session; // invited friend; deleted later
  let D1: Session; // pending join request; deleted later
  let D2: Session; // solo Leader; deleted later

  let crewId = '';
  const suffix = String(Date.now()).slice(-5);

  const http = () => request(app.getHttpServer());
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const get = (s: Session, path: string) => http().get(path).set(auth(s));
  const post = (s: Session, path: string, body: object = {}) =>
    http().post(path).set(auth(s)).send(body);
  const patch = (s: Session, path: string, body: object) =>
    http().patch(path).set(auth(s)).send(body);
  const del = (s: Session, path: string) =>
    http().delete(path).set(auth(s)).set('Content-Type', 'application/json');
  const oid = (id: string) => new Types.ObjectId(id);

  async function login(label: string): Promise<Session> {
    const res = await http()
      .post('/auth/login/guest')
      .send({ auth_id: cleanup.makeGuestAuthId(label), primaryPlatform: 0 });
    if (res.status !== 200) {
      throw new Error(`guest login ${res.status} ${JSON.stringify(res.body)}`);
    }
    const mongoId = mongoIdFromAccessToken(res.body.access_token);
    cleanup.trackUser(mongoId);
    return {
      playerId: String(res.body.data.id),
      mongoId,
      token: String(res.body.access_token),
    };
  }

  async function connect(s: Session): Promise<Socket> {
    const socket = io(`${baseUrl}/socket`, {
      auth: { token: s.token },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 15000,
    });
    sockets.push(socket);
    const welcome = await waitFor<{ status?: number }>(
      socket,
      'message',
      15000,
    );
    expect(welcome.status).toBe(202);
    await pause(300);
    return socket;
  }

  async function createCrew(s: Session, name: string, tag: string) {
    const res = await post(s, '/crew', { name, tag, visibility: 0 });
    if (res.status === 201) crewIds.add(String(res.body.data.id));
    return res;
  }

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup(`pc2_m11-${Date.now()}`);
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication<NestFastifyApplication>(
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
    const adapter = new RedisIoAdapter(app);
    await adapter.connectToRedis();
    app.useWebSocketAdapter(adapter);
    await app.init();
    allowEmptyJsonBody(app.getHttpAdapter().getInstance());
    await app.getHttpAdapter().getInstance().ready();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
    db = app.get<Connection>(getConnectionToken());
    redis = app.get(RedisService);

    L = await login('pc2_m11-leader');
    J = await login('pc2_m11-joiner');
    I = await login('pc2_m11-invitee');
    D1 = await login('pc2_m11-del-requester');
    D2 = await login('pc2_m11-del-solo');
  }, 180000);

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    try {
      const ids = [...crewIds].map(oid);
      const users = [L, J, I, D1, D2]
        .filter(Boolean)
        .map((s) => oid(s.mongoId));
      await Promise.all([
        db.collection('crews').deleteMany({ _id: { $in: ids } }),
        db.collection('crew-members').deleteMany({ crewId: { $in: ids } }),
        db
          .collection('crew-join-requests')
          .deleteMany({ crewId: { $in: ids } }),
        db
          .collection('crew-season-scores')
          .deleteMany({ crewId: { $in: ids } }),
        db
          .collection('crew-chat-messages')
          .deleteMany({ crewId: { $in: ids } }),
        db
          .collection('crew-chat-originals')
          .deleteMany({ crewId: { $in: ids } }),
        db.collection('player_blocks').deleteMany({
          $or: [{ blockerId: { $in: users } }, { blockedId: { $in: users } }],
        }),
      ]);
      await cleanup.run(db, redis);
    } catch (err) {
      console.error('[m11 cleanup] failed', err);
    }
    await app.close();
  }, 120000);

  it('create (Rukn only, clean name) → invite → join → leave rules → transfer → leave', async () => {
    const bad = await post(J, '/crew', {
      name: `Shit Kings ${suffix}`.slice(0, 20),
      tag: `B${suffix.slice(-3)}`,
      visibility: 0,
    });
    expect(bad.status).toBe(400);

    const notOwned = await post(J, '/crew', {
      name: `M11 Emb ${suffix}`,
      tag: `E${suffix.slice(-3)}`,
      emblemId: 2,
      visibility: 0,
    });
    expect(notOwned.status).toBe(400);

    const none = await get(L, '/crew/me');
    expect(none.status).toBe(200);
    expect(none.body.data).toBeNull();

    const created = await createCrew(
      L,
      `M11 Crew ${suffix}`,
      `M${suffix.slice(-3)}`,
    );
    expect(created.status).toBe(201);
    crewId = String(created.body.data.id);
    const mine = await get(L, '/crew/me');
    expect(mine.status).toBe(200);
    expect(mine.body.data).toEqual(
      expect.objectContaining({ id: crewId, myRole: LEADER, memberCount: 1 }),
    );
    expect(created.body.data.emblemId).toBe(1);
    expect(created.body.data.myRole).toBe(LEADER);
    expect(created.body.data.standing).toEqual(
      expect.objectContaining({
        listed: false,
        minQualifiedMembers: 3,
        tierThresholds: expect.any(Array),
      }),
    );

    const emblems = await get(L, '/crew/emblems');
    expect(emblems.status).toBe(200);
    expect(emblems.body.data).toEqual(
      expect.objectContaining({ equippedId: 1, canChange: true }),
    );
    expect(
      emblems.body.data.emblems.map((e: { code: string }) => e.code),
    ).toEqual(['CEM-001']);

    // Invite: only a friend or recent player can be invited.
    const fr = await post(L, '/friends/requests', { player_id: I.playerId });
    expect(fr.status).toBe(200);
    const reqId = String(fr.body.data.request_id);
    const accepted = await post(I, `/friends/requests/${reqId}/accept`);
    expect(accepted.status).toBe(200);

    const lSock = await connect(L);
    const iSock = await connect(I);
    const jSock = await connect(J);

    const invitedP = waitFor<{ invitationId?: string; invitedByName?: string }>(
      iSock,
      'crew:invite:received',
    );
    const inviteAck = await emitAck(lSock, 'crew:invite:send', {
      playerId: I.playerId,
    });
    expect(inviteAck).toEqual({ ok: true, status: 200 });
    const invited = await invitedP;
    // SOC-12o / 14e: "{inviter} invited you".
    expect(invited.invitedByName).toEqual(expect.any(String));
    const received = await get(I, '/crew/invites/received');
    expect(received.body.data[0]).toMatchObject({
      id: invited.invitationId,
      invitedByName: invited.invitedByName,
      seasonRank: null,
    });
    const inviteAccept = await emitAck(iSock, 'crew:invite:respond', {
      requestId: invited.invitationId,
      accept: true,
    });
    expect(inviteAccept).toEqual({ ok: true, status: 200 });

    const requestedP = waitFor<{ requestId?: string }>(
      lSock,
      'crew:join:requested',
    );
    expect(await emitAck(jSock, 'crew:join:request', { crewId })).toEqual({
      ok: true,
      status: 200,
    });
    const requested = await requestedP;
    expect(
      await emitAck(lSock, 'crew:join:respond', {
        requestId: requested.requestId,
        accept: true,
      }),
    ).toEqual({ ok: true, status: 200 });

    const three = await get(L, `/crew/${crewId}`);
    expect(three.body.data.memberCount).toBe(3);
    expect(three.body.data.members[0]).toEqual(
      expect.objectContaining({
        season_rxp: expect.any(Number),
        ranked_matches: expect.any(Number),
        qualified: expect.any(Boolean),
      }),
    );

    const leaderLeave = await patch(L, `/crew/${crewId}`, {
      playerId: L.playerId,
      memberAction: REMOVE,
    });
    expect(leaderLeave.status).toBe(400);

    const disband = await del(L, `/crew/${crewId}`);
    expect(disband.status).toBe(400);

    const transfer = await patch(L, `/crew/${crewId}`, {
      playerId: J.playerId,
      memberAction: MAKE_LEADER,
    });
    expect(transfer.status).toBe(200);

    const left = await patch(L, `/crew/${crewId}`, {
      playerId: L.playerId,
      memberAction: REMOVE,
    });
    expect(left.status).toBe(200);

    const two = await get(J, `/crew/${crewId}`);
    expect(two.body.data.memberCount).toBe(2);
    expect(two.body.data.myRole).toBe(LEADER);
    expect(two.body.data.standing.listed).toBe(false);
    expect(two.body.data.seasonRank).toBeNull();

    const board = await get(J, '/crew/leaderboard');
    expect(board.status).toBe(200);
    expect(typeof board.body.data.rankedCrews).toBe('number');
    expect(
      board.body.data.rows.some((r: { id: string }) => r.id === crewId),
    ).toBe(false);
  }, 120000);

  it('Crew Chat: masked for everyone, 2 s limit, history, Block both ways', async () => {
    const jSock = sockets[2];
    const iSock = sockets[1];
    const lSock = sockets[0];

    const gotP = waitFor<ChatView>(iSock, 'crew:chat:message');
    const sent = await emitAck(jSock, 'crew:chat:send', {
      text: 'gg you shit driver',
      clientId: 'c-1',
    });
    expect(sent).toMatchObject({
      ok: true,
      clientId: 'c-1',
      message: { text: 'gg you **** driver', isMe: true },
    });
    const got = await gotP;
    expect(got).toMatchObject({
      text: 'gg you **** driver',
      isMe: false,
      sender: { id: J.playerId, role: LEADER },
    });

    const fast = await emitAck(jSock, 'crew:chat:send', { text: 'again' });
    expect(fast).toMatchObject({ ok: false, code: 'RATE_LIMITED' });

    // No Stickers in Crew Chat (Chat System #3, #10, #14): any sticker is refused.
    for (const sticker of ['STK-001', 'STK-S01', '7']) {
      expect(await emitAck(jSock, 'crew:chat:send', { sticker })).toMatchObject(
        { ok: false, code: 'NO_STICKERS' },
      );
    }

    const outsider = await emitAck(lSock, 'crew:chat:send', { text: 'hi' });
    expect(outsider).toMatchObject({ ok: false, code: 'NOT_IN_CREW' });

    const history = await get(I, '/crew-chat/messages');
    expect(history.status).toBe(200);
    expect(history.body.data.retentionDays).toBe(30);
    expect(history.body.data.messages[0]).toMatchObject({
      id: got.id,
      text: 'gg you **** driver',
    });
    expect(
      await db
        .collection('crew-chat-originals')
        .countDocuments({ messageId: oid(got.id) }),
    ).toBe(1);

    // Text with the device keyboard's emoji passes the filter unchanged.
    const emojiText = '🔥 nice drift 👍🏽 👨‍👩‍👧 🇦🇪 ❤️';
    const emojiP = waitFor<ChatView>(jSock, 'crew:chat:message');
    const emoji = await emitAck(iSock, 'crew:chat:send', { text: emojiText });
    expect(emoji).toMatchObject({
      ok: true,
      message: { kind: 'text', text: emojiText, sticker: null, isMe: true },
    });
    expect(await emojiP).toMatchObject({ kind: 'text', text: emojiText });

    // A sticker row sent before Stickers left Crew Chat is still read back.
    await db.collection('crew-chat-messages').insertOne({
      crewId: oid(crewId),
      userId: oid(I.mongoId),
      kind: 'sticker',
      text: null,
      sticker: '7',
      masked: false,
      createdAt: new Date(),
    });
    const withOld = await get(J, '/crew-chat/messages');
    expect(withOld.body.data.messages[0]).toMatchObject({
      kind: 'sticker',
      sticker: '7',
      text: null,
      sender: { id: I.playerId },
    });

    // I blocks J: neither history nor live delivery shows J to I.
    const block = await post(I, '/friends/blocks', { player_id: J.playerId });
    expect(block.status).toBe(200);
    const hiddenHistory = await get(I, '/crew-chat/messages');
    expect(
      hiddenHistory.body.data.messages.some(
        (m: ChatView) => m.sender?.id === J.playerId,
      ),
    ).toBe(false);
    await pause(2100);
    const quietP = collect<ChatView>(iSock, 'crew:chat:message', 1500);
    const afterBlock = await emitAck(jSock, 'crew:chat:send', {
      text: 'hello',
    });
    expect(afterBlock.ok).toBe(true);
    expect(await quietP).toEqual([]);
    // The blocked side does not see the blocker either (R16, both ways).
    const iSays = await emitAck(iSock, 'crew:chat:send', { text: 'anyone?' });
    expect(iSays.ok).toBe(true);
    const jHistory = await get(J, '/crew-chat/messages');
    expect(
      jHistory.body.data.messages.some(
        (m: ChatView) => m.sender?.id === I.playerId,
      ),
    ).toBe(false);

    expect((await del(I, `/friends/blocks/${J.playerId}`)).status).toBe(200);

    // REST send (the Unity client): same filter, limit and delivery.
    await pause(2100);
    const restGotP = waitFor<ChatView>(iSock, 'crew:chat:message');
    const rest = await post(J, '/crew-chat/messages', {
      text: 'rest shit test',
      clientId: 'r-1',
    });
    expect(rest.status).toBe(200);
    expect(rest.body.data).toMatchObject({
      clientId: 'r-1',
      message: { text: 'rest **** test', isMe: true },
    });
    expect(await restGotP).toMatchObject({
      text: 'rest **** test',
      isMe: false,
    });
    const restFast = await post(J, '/crew-chat/messages', { text: 'again' });
    expect(restFast.status).toBe(429);
    expect(restFast.body).toMatchObject({ code: 'RATE_LIMITED' });
    const restOutsider = await post(L, '/crew-chat/messages', { text: 'hi' });
    expect(restOutsider.status).toBe(403);
    expect(restOutsider.body).toMatchObject({ code: 'NOT_IN_CREW' });
    const restSticker = await post(J, '/crew-chat/messages', {
      sticker: 'STK-S01',
    });
    expect(restSticker.status).toBe(400);
    expect(restSticker.body).toMatchObject({ code: 'NO_STICKERS' });
  }, 60000);

  it('account deletion clears join requests and membership; last member out disbands', async () => {
    const d1Sock = await connect(D1);
    expect(await emitAck(d1Sock, 'crew:join:request', { crewId })).toEqual({
      ok: true,
      status: 200,
    });
    expect(
      await db
        .collection('crew-join-requests')
        .countDocuments({ userId: oid(D1.mongoId) }),
    ).toBe(1);

    const users = app.get(UserService);
    expect((await users.deleteUserAllData(D1.mongoId)).done).toBe(true);
    expect(
      await db
        .collection('crew-join-requests')
        .countDocuments({ userId: oid(D1.mongoId) }),
    ).toBe(0);

    expect((await users.deleteUserAllData(I.mongoId)).done).toBe(true);
    const one = await get(J, `/crew/${crewId}`);
    expect(one.body.data.memberCount).toBe(1);
    // OI-019 / Legal Rule 3: the deleted player's chat text is purged.
    const iRows = await db
      .collection('crew-chat-messages')
      .countDocuments({ crewId: oid(crewId), userId: oid(I.mongoId) });
    expect(iRows).toBe(0);

    const solo = await createCrew(
      D2,
      `M11 Solo ${suffix}`,
      `S${suffix.slice(-3)}`,
    );
    expect(solo.status).toBe(201);
    const soloId = String(solo.body.data.id);
    expect((await users.deleteUserAllData(D2.mongoId)).done).toBe(true);
    expect(
      await db.collection('crews').countDocuments({ _id: oid(soloId) }),
    ).toBe(0);

    const lastOut = await patch(J, `/crew/${crewId}`, {
      playerId: J.playerId,
      memberAction: REMOVE,
    });
    expect(lastOut.status).toBe(200);
    const [crewLeft, membersLeft, chatLeft] = await Promise.all([
      db.collection('crews').countDocuments({ _id: oid(crewId) }),
      db.collection('crew-members').countDocuments({ crewId: oid(crewId) }),
      db
        .collection('crew-chat-messages')
        .countDocuments({ crewId: oid(crewId) }),
    ]);
    expect([crewLeft, membersLeft]).toEqual([0, 0]);
    // Chat System R18: disband keeps the chat text for report review; it runs
    // out on its own TTL (afterAll removes these rows).
    expect(chatLeft).toBeGreaterThan(0);
  }, 120000);
});
