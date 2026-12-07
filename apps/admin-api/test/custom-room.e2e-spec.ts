import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { GameModeStatus } from '../src/modules/gamemode/schemas/gameMode.schema';
import { MatchStatus } from '../src/modules/match-history/schemas/match-history.schema';
import {
  DoNotFinishReason,
  RoomType,
} from '../src/modules/match-player-data/schemas/match-players-data.schema';
import {
  DevicePlatform,
  UserLiveStatus,
} from '../src/modules/user/schemas/user.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

/**
 * Custom-room admin search lives on match-player-data
 * (GET /admin/match-player-data/search-rooms) after the standalone
 * custom-room module was removed.
 */
describe('CustomRoom search (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let playerDataId: string;
  let userId: string;
  let gameModeId: string;
  let matchId: string;

  const suffix = `${Date.now()}`;
  const roomId = `e2e-custom-room-${suffix}`;
  const firstName = `CrUser${suffix}`;
  const modeName = `E2E CustomRoom Mode ${suffix}`;

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const userRes = await request(app.getHttpServer())
      .post('/admin/user/create')
      .set(authHeader(accessToken))
      .send({
        firstName,
        lastName: `Room${suffix.slice(-4)}`,
        avatarId: 1,
        liveStatus: UserLiveStatus.OFFLINE,
        primaryPlatform: DevicePlatform.ANDROID,
        totalCoins: 50,
        totalTickets: 2,
        totalXp: 10,
        level: 1,
      });

    expect(userRes.status).toBe(201);
    userId = userRes.body.userId;

    const modeRes = await request(app.getHttpServer())
      .post('/admin/gamemode/create')
      .set(authHeader(accessToken))
      .send({
        name: modeName,
        identity: `e2e_cr_mode_${suffix}`,
        purpose: `E2E custom-room purpose ${suffix}`,
        map: 'e2e-cr-track',
        players: 4,
        status: GameModeStatus.ACTIVE,
      });

    expect(modeRes.status).toBe(201);
    gameModeId = modeRes.body.id;

    const matchRes = await request(app.getHttpServer())
      .post('/admin/match-history/create')
      .set(authHeader(accessToken))
      .send({
        roomId,
        gameMode: gameModeId,
        startedAt: '2026-07-16T12:00:00.000Z',
        status: MatchStatus.CREATED,
      });

    expect(matchRes.status).toBe(201);
    matchId = matchRes.body.data.id;

    const playerRes = await request(app.getHttpServer())
      .post('/admin/match-player-data/create')
      .set(authHeader(accessToken))
      .send({
        userId,
        matchId,
        roomType: RoomType.CREATED_ROOM,
        isPrivateRoom: true,
        isMaster: true,
        position: 1,
        finished: true,
        finishTimeSec: 72.25,
        dnfReason: DoNotFinishReason.NONE,
        xp: 80,
        coins: 40,
        driftScore: 900,
        topSpeed: 160,
        nitroUsage: 2,
        crashes: 0,
      });

    expect(playerRes.status).toBe(201);

    const searchRes = await request(app.getHttpServer())
      .get('/admin/match-player-data/search')
      .query({ text: userId, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchRes.status).toBe(200);
    const row = searchRes.body.data.find(
      (item: { userId: string; matchId: string }) =>
        item.userId === userId && item.matchId === matchId,
    );
    expect(row).toBeDefined();
    playerDataId = row.id;
  }, 120_000);

  afterAll(async () => {
    if (playerDataId) {
      await request(app.getHttpServer())
        .delete(`/admin/match-player-data/delete/${playerDataId}`)
        .set(authHeader(accessToken));
    }
    if (matchId) {
      await request(app.getHttpServer())
        .delete(`/admin/match-history/delete/${matchId}`)
        .set(authHeader(accessToken));
    }
    if (gameModeId) {
      await request(app.getHttpServer())
        .delete(`/admin/gamemode/delete/${gameModeId}`)
        .set(authHeader(accessToken));
    }
    if (userId) {
      await request(app.getHttpServer())
        .delete(`/admin/user/delete/${userId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('GET /admin/match-player-data/search-rooms → 400 on invalid query', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/match-player-data/search-rooms')
      .query({
        gameMode: 'not-a-mongo-id',
        roomType: 99,
        unknownField: true,
      })
      .set(authHeader(accessToken));

    expect(res.status).toBe(400);
  });

  it('GET /admin/match-player-data/search-rooms → 200 by roomId text', async () => {
    expect(playerDataId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/match-player-data/search-rooms')
      .query({ text: roomId, limit: 20, page: 0 })
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        data: expect.any(Array),
        total: expect.any(Number),
        page: 0,
        limit: 20,
      }),
    );

    const row = res.body.data.find(
      (item: { id: string }) => String(item.id) === playerDataId,
    );
    expect(row).toEqual(
      expect.objectContaining({
        roomId,
        roomType: RoomType.CREATED_ROOM,
        isPrivateRoom: true,
        roomStatus: MatchStatus.CREATED,
        firstName,
        gameModeName: modeName,
        finished: true,
        position: 1,
        xp: 80,
        coins: 40,
        driftScore: 900,
      }),
    );
    expect(Types.ObjectId.isValid(String(row.id))).toBe(true);
  });

  it('GET /admin/match-player-data/search-rooms → 200 filtered by roomType + gameMode', async () => {
    expect(playerDataId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/match-player-data/search-rooms')
      .query({
        roomType: RoomType.CREATED_ROOM,
        gameMode: gameModeId,
        isPrivateRoom: 'true',
        finished: 'true',
        limit: 20,
        page: 0,
      })
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);

    const row = res.body.data.find(
      (item: { id: string }) => String(item.id) === playerDataId,
    );
    expect(row).toBeDefined();
    expect(row).toEqual(
      expect.objectContaining({
        roomId,
        roomType: RoomType.CREATED_ROOM,
        isPrivateRoom: true,
        finished: true,
      }),
    );
  });

  it('GET /admin/match-player-data/search-rooms → empty when filters miss', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/match-player-data/search-rooms')
      .query({
        text: `no-such-room-${suffix}`,
        limit: 10,
        page: 0,
      })
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.total).toBe(0);
  });
});
