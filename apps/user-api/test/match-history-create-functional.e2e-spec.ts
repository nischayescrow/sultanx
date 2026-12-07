/**
 * Functional correctness for POST /match-history/create after join-row optimization.
 *
 * Covers: auth/validation, create_new, reuse, join stub shape, live status,
 * DriftDual single-row reuse, FreeToPlay multi-row insert, second player join.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=match-history-create-functional
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { UserLiveStatus } from '../src/modules/user/schemas/user.schema';
import { RoomType } from '../src/modules/match-player-data/schemas/match-players-data.schema';

async function resolveModeId(
  h: E2eHarness,
  identity: string,
): Promise<string | undefined> {
  const doc = await h.connection
    .collection('gameModes')
    .findOne({ identity }, { projection: { _id: 1 } });
  return doc?._id ? String(doc._id) : undefined;
}

/** Mongo user _id from JWT (session.userId is the public playerId). */
function mongoUserIdFromSession(session: GuestSession): string {
  const payload = JSON.parse(
    Buffer.from(session.accessToken.split('.')[1], 'base64url').toString(
      'utf8',
    ),
  );
  return String(payload.user_id);
}

describe('POST /match-history/create functional', () => {
  let h: E2eHarness;
  let primary: GuestSession;
  let secondary: GuestSession;
  let driftDualId: string | undefined;
  let freeToPlayId: string | undefined;

  beforeAll(async () => {
    h = await createE2eHarness();
    primary = await h.auth('mh-create-fn-a');
    secondary = await h.auth('mh-create-fn-b');
    driftDualId = await resolveModeId(h, 'DriftDual');
    freeToPlayId = await resolveModeId(h, 'FreeToPlay');
  }, 180000);

  afterAll(async () => {
    await closeHarness(h);
  }, 120000);

  const create = (
    session: GuestSession,
    body: Record<string, unknown>,
  ) =>
    request(h.server)
      .post('/match-history/create')
      .set(h.authHeader(session.accessToken))
      .send(body);

  it('rejects unauthorized and invalid body', async () => {
    const noAuth = await request(h.server)
      .post('/match-history/create')
      .send({
        room_id: h.cleanup.makeRoomId('noauth'),
        game_mode: new Types.ObjectId().toHexString(),
        started_at: new Date().toISOString(),
        room_type: RoomType.ONLINE_ROOM,
      });
    expect(noAuth.status).toBe(401);

    const bad = await create(primary, { room_id: 'x' });
    expect(bad.status).toBe(400);
  });

  it('DriftDual: creates match + unsettled join stub + sets IN_GAME', async () => {
    expect(driftDualId).toBeTruthy();
    const roomId = h.cleanup.makeRoomId('dd-create');

    const res = await create(primary, {
      room_id: roomId,
      game_mode: driftDualId,
      started_at: new Date().toISOString(),
      room_type: RoomType.ONLINE_ROOM,
      isPrivateRoom: false,
    });

    expect([200, 201]).toContain(res.status);
    expect(res.body?.message).toMatch(/created/i);
    const matchId = String(res.body.match_id);
    expect(Types.ObjectId.isValid(matchId)).toBe(true);
    h.cleanup.trackMatch(matchId);

    const match = await request(h.server)
      .get(`/match-history/find/${matchId}`)
      .set(h.authHeader(primary.accessToken));
    expect(match.status).toBe(200);

    const byRoom = await request(h.server)
      .get(`/match-history/room/${roomId}`)
      .set(h.authHeader(primary.accessToken));
    expect(byRoom.status).toBe(200);

    const userOid = new Types.ObjectId(mongoUserIdFromSession(primary));
    const matchOid = new Types.ObjectId(matchId);
    const stubs = await h.connection
      .collection('match-player-data')
      .find({ userId: userOid, matchId: matchOid })
      .toArray();

    expect(stubs.length).toBe(1);
    expect(stubs[0].settled).toBe(false);
    expect(stubs[0].settledAt == null).toBe(true);
    expect(stubs[0].xp).toBe(0);
    expect(stubs[0].coins).toBe(0);
    expect(stubs[0].driftScore).toBe(0);

    const user = await h.connection
      .collection('users')
      .findOne({ _id: userOid }, { projection: { liveStatus: 1 } });
    expect(user?.liveStatus).toBe(UserLiveStatus.IN_GAME);
  });

  it('DriftDual: reusing same room returns same match_id and does not insert second row', async () => {
    expect(driftDualId).toBeTruthy();
    const roomId = h.cleanup.makeRoomId('dd-reuse');

    const first = await create(primary, {
      room_id: roomId,
      game_mode: driftDualId,
      started_at: new Date().toISOString(),
      room_type: RoomType.ONLINE_ROOM,
    });
    expect([200, 201]).toContain(first.status);
    const matchId = String(first.body.match_id);
    h.cleanup.trackMatch(matchId);

    const second = await create(primary, {
      room_id: roomId,
      game_mode: driftDualId,
      started_at: new Date().toISOString(),
      room_type: RoomType.ONLINE_ROOM,
    });
    expect([200, 201]).toContain(second.status);
    expect(String(second.body.match_id)).toBe(matchId);

    const stubs = await h.connection
      .collection('match-player-data')
      .find({
        userId: new Types.ObjectId(mongoUserIdFromSession(primary)),
        matchId: new Types.ObjectId(matchId),
      })
      .toArray();

    expect(stubs.length).toBe(1);
    expect(stubs[0].settled).toBe(false);
  });

  it('DriftDual: second player can join the same match (own join stub)', async () => {
    expect(driftDualId).toBeTruthy();
    const roomId = h.cleanup.makeRoomId('dd-2p');

    const a = await create(primary, {
      room_id: roomId,
      game_mode: driftDualId,
      started_at: new Date().toISOString(),
      room_type: RoomType.ONLINE_ROOM,
    });
    expect([200, 201]).toContain(a.status);
    const matchId = String(a.body.match_id);
    h.cleanup.trackMatch(matchId);

    const b = await create(secondary, {
      room_id: roomId,
      game_mode: driftDualId,
      started_at: new Date().toISOString(),
      room_type: RoomType.ONLINE_ROOM,
    });
    expect([200, 201]).toContain(b.status);
    expect(String(b.body.match_id)).toBe(matchId);

    const rows = await h.connection
      .collection('match-player-data')
      .find({ matchId: new Types.ObjectId(matchId) })
      .toArray();

    expect(rows.length).toBe(2);
    const userIds = new Set(rows.map((r) => String(r.userId)));
    expect(userIds.has(mongoUserIdFromSession(primary))).toBe(true);
    expect(userIds.has(mongoUserIdFromSession(secondary))).toBe(true);
    expect(rows.every((r) => r.settled === false)).toBe(true);
  });

  it('FreeToPlay: each create on same room inserts a new unsettled join row', async () => {
    expect(freeToPlayId).toBeTruthy();
    const roomId = h.cleanup.makeRoomId('ftp-multi');

    const first = await create(primary, {
      room_id: roomId,
      game_mode: freeToPlayId,
      started_at: new Date().toISOString(),
      room_type: RoomType.ONLINE_ROOM,
    });
    expect([200, 201]).toContain(first.status);
    const matchId = String(first.body.match_id);
    h.cleanup.trackMatch(matchId);

    const second = await create(primary, {
      room_id: roomId,
      game_mode: freeToPlayId,
      started_at: new Date().toISOString(),
      room_type: RoomType.ONLINE_ROOM,
    });
    expect([200, 201]).toContain(second.status);
    expect(String(second.body.match_id)).toBe(matchId);

    const stubs = await h.connection
      .collection('match-player-data')
      .find({
        userId: new Types.ObjectId(mongoUserIdFromSession(primary)),
        matchId: new Types.ObjectId(matchId),
      })
      .sort({ createdAt: 1 })
      .toArray();

    expect(stubs.length).toBeGreaterThanOrEqual(2);
    expect(stubs.every((r) => r.settled === false)).toBe(true);
  });
});
