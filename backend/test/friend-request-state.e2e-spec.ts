/**
 * Friend request state (PC-2 bug 2026-11-06, Friend System R10 / R15, SOC-01)
 * against the development Mongo and Redis:
 * - a double tap on Add friend makes one request; the repeat answers
 *   409 REQUEST_PENDING with `relation: pending_out`;
 * - after Accept, a new request answers 409 ALREADY_FRIENDS with
 *   `relation: friends`, and no row is added;
 * - `GET /profile/:playerId` carries the viewer's relation (Mini-Card button),
 *   which follows send → accept → remove; after Remove a new request is allowed.
 * Guests and their friend rows are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=friend-request-state --testPathIgnorePatterns=prod-live-api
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
import { AppModule } from '../src/app.module';
import { RedisService } from '../src/modules/redis/redis.service';
import { E2eMongoCleanup } from './utils/mongo-cleanup';
import { mongoIdFromAccessToken } from './utils/e2e-harness';

type Session = { playerId: string; mongoId: string; token: string };

describe('Friend request state: duplicates, already friends, profile relation (e2e)', () => {
  let app: NestFastifyApplication;
  let db: Connection;
  let redis: RedisService;
  let cleanup: E2eMongoCleanup;
  let A: Session;
  let B: Session;

  const oid = (s: Session) => new Types.ObjectId(s.mongoId);
  const http = () => request(app.getHttpServer());
  const get = (s: Session, path: string) =>
    http().get(path).set('Authorization', `Bearer ${s.token}`);
  const post = (s: Session, path: string, body: object = {}) =>
    http().post(path).set('Authorization', `Bearer ${s.token}`).send(body);
  const del = (s: Session, path: string) =>
    http().delete(path).set('Authorization', `Bearer ${s.token}`);
  const relation = async (viewer: Session, other: Session) =>
    (await get(viewer, `/profile/${other.playerId}`)).body.data.relation;
  const rowsBetween = () =>
    db.collection('friend-req').countDocuments({
      $or: [
        { senderId: oid(A), receiverId: oid(B) },
        { senderId: oid(B), receiverId: oid(A) },
      ],
    });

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
      token: res.body.access_token,
    };
  }

  beforeAll(async () => {
    cleanup = new E2eMongoCleanup(`pc2-frs-${Date.now()}`);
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
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    db = app.get<Connection>(getConnectionToken());
    redis = app.get(RedisService);
    A = await login('pc2-frs-a');
    B = await login('pc2-frs-b');
  }, 180000);

  afterAll(async () => {
    const ids = [A, B].filter(Boolean).map(oid);
    try {
      await db.collection('friend-req').deleteMany({
        $or: [{ senderId: { $in: ids } }, { receiverId: { $in: ids } }],
      });
      const res = await cleanup.run(db, redis);
      // eslint-disable-next-line no-console
      console.log(
        `[friend-request-state cleanup] users=${res.users} docs=${res.docs}`,
      );
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[friend-request-state cleanup] failed', err);
    }
    await app.close();
  }, 120000);

  it('a double tap on Add friend makes one request; the repeat is REQUEST_PENDING', async () => {
    expect(await relation(A, B)).toBe('none');
    const [one, two] = await Promise.all([
      post(A, '/friends/requests', { player_id: B.playerId }),
      post(A, '/friends/requests', { player_id: B.playerId }),
    ]);
    const statuses = [one.status, two.status].sort();
    expect(statuses).toEqual([200, 409]);
    const refused = one.status === 409 ? one : two;
    expect(refused.body).toMatchObject({
      code: 'REQUEST_PENDING',
      relation: 'pending_out',
    });
    expect(await rowsBetween()).toBe(1);

    const again = await post(A, '/friends/requests', { player_id: B.playerId });
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({
      code: 'REQUEST_PENDING',
      relation: 'pending_out',
    });
    expect(await rowsBetween()).toBe(1);

    expect(await relation(A, B)).toBe('pending_out');
    expect(await relation(B, A)).toBe('pending_in');
    expect(
      (await get(A, `/profile/${A.playerId}`)).body.data.relation,
    ).toBeNull();
  }, 60000);

  it('after Accept a new request is ALREADY_FRIENDS and the card reads friends', async () => {
    const incoming = (await get(B, '/friends/requests')).body.data.incoming;
    const reqId = incoming.find(
      (r: { player: { player_id: string } }) =>
        r.player.player_id === A.playerId,
    ).request_id as string;
    expect((await post(B, `/friends/requests/${reqId}/accept`)).status).toBe(
      200,
    );

    for (const [from, to] of [
      [A, B],
      [B, A],
    ]) {
      const res = await post(from, '/friends/requests', {
        player_id: to.playerId,
      });
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: 'ALREADY_FRIENDS',
        relation: 'friends',
      });
      expect(await relation(from, to)).toBe('friends');
    }
    expect(await rowsBetween()).toBe(1);
  }, 60000);

  it('after Remove the card reads none and Add friend works again (R15)', async () => {
    expect((await del(A, `/friends/${B.playerId}`)).status).toBe(200);
    expect(await relation(A, B)).toBe('none');
    expect(await relation(B, A)).toBe('none');
    const sent = await post(A, '/friends/requests', { player_id: B.playerId });
    expect(sent.status).toBe(200);
    expect(sent.body.data.status).toBe('pending');
    expect(await relation(A, B)).toBe('pending_out');
  }, 60000);
});
