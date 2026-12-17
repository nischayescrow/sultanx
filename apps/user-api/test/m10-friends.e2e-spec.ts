/**
 * M10 Friends, Recent Players, Block/Report against the development Mongo and
 * Redis (Friend System FINAL 2026-10-20; user decisions 2026-10-26: block
 * applies in the GDD direction only, receiver-full refused with a toast code,
 * ADM-18 queue + case + Dismiss):
 * - search by exact Username (any case) or 10-digit Player ID, no partial;
 * - request → accept over REST, both players' sockets update live;
 * - Reject is silent: the sender hears nothing and still sees Pending;
 * - mutual requests become friends; pending caps 50 out / 50 in (51st refused);
 * - block ends the friendship and hides the blocker from search and requests;
 * - a report lands in the moderation queue; Support dismisses it;
 * - Recent Players: both sides, mode + time, blocked players hidden.
 * Guests, their rows and the fake pending rows are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m10-friends --testPathIgnorePatterns=prod-live-api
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
import { RedisIoAdapter } from '../src/modules/socket/redis-io.adapter';
import { RedisService } from '../src/modules/redis/redis.service';
import { UserService } from '../src/modules/user/user.service';
import { RecentPlayerService } from '../src/modules/recent-player/recent-player.service';
import { E2eMongoCleanup } from './utils/mongo-cleanup';
import { mongoIdFromAccessToken } from './utils/e2e-harness';

type Session = {
  playerId: string;
  mongoId: string;
  token: string;
  username: string;
};

function waitFor<T>(
  socket: Socket,
  event: string,
  ms = 8000,
  pred?: (p: T) => boolean,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, on);
      reject(new Error(`timeout waiting for ${event}`));
    }, ms);
    function on(p: T) {
      if (pred && !pred(p)) return;
      clearTimeout(timer);
      socket.off(event, on);
      resolve(p);
    }
    socket.on(event, on);
  });
}

function collect<T>(socket: Socket, event: string, ms: number): Promise<T[]> {
  const got: T[] = [];
  const on = (p: T) => got.push(p);
  socket.on(event, on);
  return new Promise((resolve) =>
    setTimeout(() => {
      socket.off(event, on);
      resolve(got);
    }, ms),
  );
}

describe('M10 Friends / Recent / Block / Report (e2e)', () => {
  let app: NestFastifyApplication;
  let baseUrl: string;
  let db: Connection;
  let redis: RedisService;
  let cleanup: E2eMongoCleanup;
  const sockets: Socket[] = [];
  let A: Session;
  let B: Session;
  let C: Session;
  let D: Session;

  const oid = (s: Session) => new Types.ObjectId(s.mongoId);
  const http = () => request(app.getHttpServer());
  const get = (s: Session, path: string) =>
    http().get(path).set('Authorization', `Bearer ${s.token}`);
  const post = (s: Session, path: string, body: object = {}) =>
    http().post(path).set('Authorization', `Bearer ${s.token}`).send(body);
  const del = (s: Session, path: string) =>
    http().delete(path).set('Authorization', `Bearer ${s.token}`);

  async function login(label: string): Promise<Session> {
    const res = await http()
      .post('/auth/login/guest')
      .send({ auth_id: cleanup.makeGuestAuthId(label), primaryPlatform: 0 });
    if (res.status !== 200) {
      throw new Error(`guest login ${res.status} ${JSON.stringify(res.body)}`);
    }
    const mongoId = mongoIdFromAccessToken(res.body.access_token);
    cleanup.trackUser(mongoId);
    const user = await db
      .collection('users')
      .findOne({ _id: new Types.ObjectId(mongoId) }, { projection: { firstName: 1 } });
    return {
      playerId: String(res.body.data.id),
      mongoId,
      token: res.body.access_token,
      username: String(user?.firstName ?? ''),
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
    const welcome = await waitFor<{ status?: number }>(socket, 'message', 15000);
    expect(welcome.status).toBe(202);
    await new Promise((r) => setTimeout(r, 500));
    return socket;
  }

  /** `n` fake pending rows for the cap tests (other side = a random id). */
  async function fakePending(n: number, side: 'out' | 'in', s: Session) {
    const expiresAt = new Date(Date.now() + 86400000);
    const rows = Array.from({ length: n }, () => {
      const other = new Types.ObjectId();
      return {
        senderId: side === 'out' ? oid(s) : other,
        receiverId: side === 'out' ? other : oid(s),
        status: 0,
        expiresAt,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    });
    await db.collection('friend-req').insertMany(rows);
  }

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup(`m10-${Date.now()}`);
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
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
    await app.getHttpAdapter().getInstance().ready();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
    db = app.get<Connection>(getConnectionToken());
    redis = app.get(RedisService);

    A = await login('m10-a');
    B = await login('m10-b');
    C = await login('m10-c');
    D = await login('m10-d');
  }, 180000);

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    const ids = [A, B, C, D].filter(Boolean).map(oid);
    try {
      await db.collection('friend-req').deleteMany({
        $or: [{ senderId: { $in: ids } }, { receiverId: { $in: ids } }],
      });
      await db.collection('recent-players').deleteMany({
        $or: [{ userId: { $in: ids } }, { recentPlayerId: { $in: ids } }],
      });
      await db.collection('player_blocks').deleteMany({
        $or: [{ blockerId: { $in: ids } }, { blockedId: { $in: ids } }],
      });
      const cases = await db
        .collection('report_cases')
        .find({ reportedId: { $in: ids } })
        .project({ _id: 1 })
        .toArray();
      await db
        .collection('player_reports')
        .deleteMany({ $or: [{ reporterId: { $in: ids } }, { reportedId: { $in: ids } }] });
      await db
        .collection('report_cases')
        .deleteMany({ _id: { $in: cases.map((c) => c._id) } });
      const res = await cleanup.run(db, redis);
      // eslint-disable-next-line no-console
      console.log(`[m10 cleanup] users=${res.users} docs=${res.docs}`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[m10 cleanup] failed', err);
    }
    await app.close();
  }, 120000);

  it('search: exact Username in any case or Player ID; no partial; not yourself', async () => {
    const byName = await get(A, `/friends/search?q=${encodeURIComponent(B.username.toUpperCase())}`);
    expect(byName.status).toBe(200);
    expect(byName.body.data.player.player_id).toBe(B.playerId);
    expect(byName.body.data.relation).toBe('none');
    expect(byName.body.data.player).toEqual(
      expect.objectContaining({ level: expect.any(Number), rank: expect.any(Object) }),
    );
    expect(byName.body.data.player.online).toBeUndefined();

    const byId = await get(A, `/friends/search?q=${B.playerId}`);
    expect(byId.body.data.player.username).toBe(B.username);

    const partial = await get(A, `/friends/search?q=${encodeURIComponent(B.username.slice(0, -2))}`);
    expect(partial.body.data).toBeNull();
    const self = await get(A, `/friends/search?q=${A.playerId}`);
    expect(self.body.data).toBeNull();
  });

  it('request → accept: both lists update live over the socket', async () => {
    const sa = await connect(A);
    const sb = await connect(B);

    const received = waitFor<{ request: { id: string; sender: { id: string } } }>(
      sb,
      'friend:request:received',
    );
    const sent = await post(A, '/friends/requests', { player_id: B.playerId });
    expect(sent.status).toBe(200);
    expect(sent.body.data.status).toBe('pending');
    const reqId = sent.body.data.request_id as string;
    expect((await received).request).toMatchObject({
      id: reqId,
      sender: { id: A.playerId },
    });

    const incoming = await get(B, '/friends/requests');
    const row = incoming.body.data.incoming.find(
      (r: { request_id: string }) => r.request_id === reqId,
    );
    expect(row.player.player_id).toBe(A.playerId);
    const days = (Date.parse(row.expires_at) - Date.parse(row.created_at)) / 86400000;
    expect(Math.round(days)).toBe(30);
    const outgoing = await get(A, '/friends/requests');
    expect(outgoing.body.data.outgoing.map((r: { request_id: string }) => r.request_id)).toContain(reqId);
    expect((await get(B, '/friends')).body.data.incoming_count).toBe(1);

    const aUpdated = waitFor<{ request_id: string; state: string }>(
      sa,
      'friend:request:updated',
    );
    const aPresence = waitFor<{ totalFriends?: number }>(sa, 'friend:presence:changed');
    const bPresence = waitFor<{ totalFriends?: number }>(sb, 'friend:presence:changed');
    const acc = await post(B, `/friends/requests/${reqId}/accept`);
    expect(acc.status).toBe(200);
    expect(await aUpdated).toEqual({ request_id: reqId, state: 'accepted' });
    expect((await aPresence).totalFriends).toBe(1);
    expect((await bPresence).totalFriends).toBe(1);

    const aList = (await get(A, '/friends')).body.data;
    const bList = (await get(B, '/friends')).body.data;
    expect(aList.friends.map((f: { player_id: string }) => f.player_id)).toEqual([B.playerId]);
    expect(bList.friends.map((f: { player_id: string }) => f.player_id)).toEqual([A.playerId]);
    expect(aList.friends[0].online).toBe(true);
    expect(aList).toMatchObject({ count: 1, cap: 200 });

    const again = await post(A, '/friends/requests', { player_id: B.playerId });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_FRIENDS');
  }, 60000);

  it('reject is silent: the sender hears nothing and still sees Pending', async () => {
    const sc = await connect(C);
    const sent = await post(C, '/friends/requests', { player_id: A.playerId });
    const reqId = sent.body.data.request_id as string;

    const heard = collect(sc, 'friend:request:updated', 1500);
    const heardMsg = collect<{ status?: number }>(sc, 'message', 1500);
    const rej = await post(A, `/friends/requests/${reqId}/reject`);
    expect(rej.status).toBe(200);
    expect(await heard).toEqual([]);
    expect(await heardMsg).toEqual([]);

    const cOut = (await get(C, '/friends/requests')).body.data.outgoing;
    expect(cOut.map((r: { request_id: string }) => r.request_id)).toContain(reqId);
    const aIn = (await get(A, '/friends/requests')).body.data.incoming;
    expect(aIn).toEqual([]);
    const search = await get(C, `/friends/search?q=${A.playerId}`);
    expect(search.body.data.relation).toBe('pending_out');
    const resend = await post(C, '/friends/requests', { player_id: A.playerId });
    expect(resend.body.code).toBe('REQUEST_PENDING');

    // The sender can still cancel it.
    expect((await del(C, `/friends/requests/${reqId}`)).status).toBe(200);
  });

  it('mutual requests become friends at once', async () => {
    const first = await post(D, '/friends/requests', { player_id: C.playerId });
    expect(first.body.data.status).toBe('pending');
    const second = await post(C, '/friends/requests', { player_id: D.playerId });
    expect(second.status).toBe(200);
    expect(second.body.data.status).toBe('friends');
    const cList = (await get(C, '/friends')).body.data.friends;
    expect(cList.map((f: { player_id: string }) => f.player_id)).toContain(D.playerId);
  });

  it('Friends #8: a rejected request is gone; adding back sends a new request, friends only on accept', async () => {
    const sent = await post(B, '/friends/requests', { player_id: C.playerId });
    const reqId = sent.body.data.request_id as string;
    expect((await post(C, `/friends/requests/${reqId}/reject`)).status).toBe(200);

    const back = await post(C, '/friends/requests', { player_id: B.playerId });
    expect(back.status).toBe(200);
    expect(back.body.data.status).toBe('pending');
    const bIn = (await get(B, '/friends/requests')).body.data.incoming;
    expect(bIn.map((r: { player: { player_id: string } }) => r.player.player_id)).toContain(C.playerId);
    expect((await get(B, `/friends/search?q=${C.playerId}`)).body.data.relation).toBe('pending_in');
    expect((await get(C, '/friends')).body.data.friends.map((f: { player_id: string }) => f.player_id))
      .not.toContain(B.playerId);

    const acc = await post(B, `/friends/requests/${back.body.data.request_id}/accept`);
    expect(acc.status).toBe(200);
    expect((await get(B, `/friends/search?q=${C.playerId}`)).body.data.relation).toBe('friends');
    const open = await db.collection('friend-req').countDocuments({
      $or: [
        { senderId: oid(B), receiverId: oid(C) },
        { senderId: oid(C), receiverId: oid(B) },
      ],
      status: { $ne: 1 },
    });
    expect(open).toBe(0);   // B's rejected request went with the friendship

    expect((await del(B, `/friends/${C.playerId}`)).status).toBe(200);   // back to no relation
  });

  it('the 51st pending request is refused, both ways', async () => {
    await fakePending(50, 'out', D);
    const out = await post(D, '/friends/requests', { player_id: A.playerId });
    expect(out.status).toBe(409);
    expect(out.body.code).toBe('PENDING_OUT_FULL');

    await fakePending(50, 'in', B);
    const inn = await post(C, '/friends/requests', { player_id: B.playerId });
    expect(inn.status).toBe(409);
    expect(inn.body.code).toBe('PENDING_IN_FULL');

    // Fake rows have random counterparts; drop them before the next checks.
    await db.collection('friend-req').deleteMany({
      $or: [
        { senderId: oid(D), receiverId: { $nin: [oid(A), oid(B), oid(C)] } },
        { receiverId: oid(B), senderId: { $nin: [oid(A), oid(C), oid(D)] } },
      ],
    });
  });

  it('block ends the friendship and hides the blocker from search and requests', async () => {
    const blocked = await post(B, '/friends/blocks', { player_id: A.playerId });
    expect(blocked.status).toBe(200);

    expect((await get(A, '/friends')).body.data.friends).toEqual([]);
    expect((await get(B, '/friends')).body.data.friends).toEqual([]);

    expect((await get(A, `/friends/search?q=${B.playerId}`)).body.data).toBeNull();
    expect(
      (await get(A, `/friends/search?q=${encodeURIComponent(B.username)}`)).body.data,
    ).toBeNull();
    const send = await post(A, '/friends/requests', { player_id: B.playerId });
    expect(send.status).toBe(404);
    expect(send.body.code).toBe('PLAYER_NOT_FOUND');

    // Profile #13: the blocker's profile is unavailable to the blocked player.
    const prof = await get(A, `/profile/${B.playerId}`);
    expect(prof.status).toBe(404);
    expect(prof.body.code).toBe('PROFILE_UNAVAILABLE');
    expect((await get(B, `/profile/${A.playerId}`)).status).toBe(200);

    // GDD direction only: the blocker still finds them, marked blocked.
    const fromB = await get(B, `/friends/search?q=${A.playerId}`);
    expect(fromB.body.data.relation).toBe('blocked');
    const list = (await get(B, '/friends/blocks')).body.data;
    expect(list.map((p: { player_id: string }) => p.player_id)).toEqual([A.playerId]);

    // G07 (Chat #16 / #26): in-match Emoji / voice hidden both ways, one list with no direction.
    const hidA = await get(A, `/friends/blocks/hidden?ids=${B.mongoId},${C.mongoId}`);
    expect(hidA.status).toBe(200);
    expect(hidA.body.data.ids).toEqual([B.mongoId]);
    expect((await get(B, `/friends/blocks/hidden?ids=${A.mongoId}`)).body.data.ids).toEqual([A.mongoId]);
    expect((await get(C, `/friends/blocks/hidden?ids=${A.mongoId},${B.mongoId}`)).body.data.ids).toEqual([]);
    expect((await get(A, '/friends/blocks/hidden?ids=nope')).status).toBe(400);
    // BF70 · TC-660: the game asks with Player IDs; they come back as asked, both ways
    expect(
      (await get(A, `/friends/blocks/hidden?ids=${B.playerId},${C.playerId}`))
        .body.data.ids,
    ).toEqual([B.playerId]);
    expect(
      (await get(B, `/friends/blocks/hidden?ids=${A.playerId}`)).body.data.ids,
    ).toEqual([A.playerId]);

    // Recent: the blocker no longer sees them; the other side still does.
    await app.get(RecentPlayerService).recordEncounter(B.mongoId, A.mongoId, null);
    const bRecent = (await get(B, '/friends/recent')).body.data;
    expect(bRecent.map((r: { player: { player_id: string } }) => r.player.player_id)).not.toContain(A.playerId);
    const aRecent = (await get(A, '/friends/recent')).body.data;
    expect(aRecent.map((r: { player: { player_id: string } }) => r.player.player_id)).toContain(B.playerId);

    expect((await del(B, `/friends/blocks/${A.playerId}`)).body.data.unblocked).toBe(true);
    expect((await get(A, `/friends/search?q=${B.playerId}`)).body.data.relation).toBe('none');
    expect((await get(A, `/friends/blocks/hidden?ids=${B.mongoId}`)).body.data.ids).toEqual([]);
  });

  it('Recent Players: both sides, mode and time, a repeat moves to the top', async () => {
    const mode = await db.collection('gameModes').findOne({ identity: 'DriftDual' });
    const svc = app.get(RecentPlayerService);
    await svc.recordEncounter(A.mongoId, C.mongoId, mode ? String(mode._id) : null);
    await svc.recordEncounter(A.mongoId, D.mongoId, null);

    let aRecent = (await get(A, '/friends/recent')).body;
    expect(aRecent.data[0].player.player_id).toBe(D.playerId);
    const cRow = aRecent.data.find(
      (r: { player: { player_id: string } }) => r.player.player_id === C.playerId,
    );
    if (mode) expect(cRow.mode.name).toBeTruthy();
    expect(cRow.relation).toBe('none');
    // Friend R18 (GDD 2026-10-31): no time on the row; newest first.
    expect(cRow.met_at).toBeUndefined();

    await svc.recordEncounter(C.mongoId, A.mongoId, null);
    aRecent = (await get(A, '/friends/recent')).body;
    expect(aRecent.data[0].player.player_id).toBe(C.playerId);
    const cRecent = (await get(C, '/friends/recent')).body.data;
    expect(cRecent[0].player.player_id).toBe(A.playerId);

    // Friends stay on the list with the Friends state (SOC-09f).
    await svc.recordEncounter(C.mongoId, D.mongoId, null);
    const cAfter = (await get(C, '/friends/recent')).body.data;
    expect(cAfter[0]).toMatchObject({
      player: { player_id: D.playerId },
      relation: 'friends',
    });
  });

  it('a report lands in the moderation queue; Support dismisses it', async () => {
    const r1 = await post(A, '/reports', {
      player_id: D.playerId,
      reason: 'harassment',
      surface: 'recent',
    });
    expect(r1.status).toBe(200);
    expect(r1.body.data.counted).toBe(true);
    const caseId = r1.body.data.case_id as string;
    const r2 = await post(A, '/reports', {
      player_id: D.playerId,
      reason: 'harassment',
      surface: 'friend_list',
    });
    expect(r2.body.data).toEqual({ case_id: caseId, counted: false });
    const r3 = await post(C, '/reports', {
      player_id: D.playerId,
      reason: 'harassment',
      surface: 'post_match',
    });
    expect(r3.body.data.case_id).toBe(caseId);

    const bad = await post(A, '/reports', {
      player_id: D.playerId,
      reason: 'spam',
      surface: 'recent',
    });
    expect(bad.status).toBe(400);
    const self = await post(A, '/reports', {
      player_id: A.playerId,
      reason: 'cheating',
      surface: 'search',
    });
    expect(self.body.code).toBe('REPORT_SELF');

    const kase = await db
      .collection('report_cases')
      .findOne({ _id: new Types.ObjectId(caseId) });
    expect(kase).toMatchObject({ status: 'open', reportCount: 2, reason: 'harassment' });
    expect(kase?.surfaces).toEqual(expect.arrayContaining(['recent', 'post_match']));

    // Players cannot read the queue.
    expect((await get(B, '/reports/admin')).status).toBe(403);

    // B acts as Support (role 7) for the admin routes.
    await db.collection('users').updateOne({ _id: oid(B) }, { $set: { role: 7 } });
    await app.get(UserService).syncCanonicalUserCache(B.mongoId);
    try {
      const queue = await get(B, '/reports/admin?status=open&reason=harassment');
      expect(queue.status).toBe(200);
      const row = queue.body.data.find((c: { case_id: string }) => c.case_id === caseId);
      expect(row).toMatchObject({
        reported: { player_id: D.playerId },
        reports: 2,
        status: 'open',
      });
      const detail = await get(B, `/reports/admin/${caseId}`);
      expect(detail.body.data.reports).toHaveLength(2);
      const dismissed = await post(B, `/reports/admin/${caseId}/dismiss`, {
        note: 'M10 e2e',
      });
      expect(dismissed.status).toBe(200);
      expect(dismissed.body.data.status).toBe('dismissed');
      const twice = await post(B, `/reports/admin/${caseId}/dismiss`, {});
      expect(twice.body.code).toBe('CASE_NOT_OPEN');
    } finally {
      await db.collection('users').updateOne({ _id: oid(B) }, { $unset: { role: '' } });
      await app.get(UserService).syncCanonicalUserCache(B.mongoId);
    }

    // A new report after a dismissal opens a new case.
    const r4 = await post(A, '/reports', {
      player_id: D.playerId,
      reason: 'harassment',
      surface: 'search',
    });
    expect(r4.body.data.case_id).not.toBe(caseId);
  });

  it('remove friend is silent and mutual; legacy socket reject sends nothing to the sender', async () => {
    const rm = await del(C, `/friends/${D.playerId}`);
    expect(rm.status).toBe(200);
    expect((await get(D, '/friends')).body.data.friends).toEqual([]);
    expect((await del(C, `/friends/${D.playerId}`)).body.code).toBe('NOT_FRIENDS');

    const sd = await connect(D);
    const sent = await post(C, '/friends/requests', { player_id: D.playerId });
    const reqId = sent.body.data.request_id as string;
    const cSock = await connect(C);
    const heard = collect<{ status?: number }>(cSock, 'message', 1500);
    sd.emit('friend:request:reject', { requestId: reqId });
    expect(await heard).toEqual([]);
    const row = await db
      .collection('friend-req')
      .findOne({ _id: new Types.ObjectId(reqId) });
    expect(row?.status).toBe(2);
  });
});
