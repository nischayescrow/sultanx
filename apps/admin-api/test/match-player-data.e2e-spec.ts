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

describe('MatchPlayerDataModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;
  let userId: string;
  let gameModeId: string;
  let matchId: string;

  const suffix = `${Date.now()}`;
  const roomId = `e2e-mpd-room-${suffix}`;

  let createPayload: Record<string, unknown>;

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const userRes = await request(app.getHttpServer())
      .post('/admin/user/create')
      .set(authHeader(accessToken))
      .send({
        firstName: `E2EMpd${suffix}`,
        lastName: `User${suffix.slice(-4)}`,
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
        name: `E2E MPD Mode ${suffix}`,
        identity: `e2e_mpd_mode_${suffix}`,
        purpose: `E2E match-player-data purpose ${suffix}`,
        map: 'e2e-mpd-track',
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
        startedAt: '2026-07-16T11:00:00.000Z',
        status: MatchStatus.CREATED,
      });

    expect(matchRes.status).toBe(201);
    matchId = matchRes.body.data.id;

    createPayload = {
      userId,
      matchId,
      roomType: RoomType.ONLINE_ROOM,
      isPrivateRoom: false,
      isMaster: true,
      position: 1,
      finished: true,
      finishTimeSec: 88.5,
      dnfReason: DoNotFinishReason.NONE,
      xp: 100,
      coins: 50,
      driftScore: 1200,
      topSpeed: 180,
      nitroUsage: 3,
      crashes: 1,
    };
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/match-player-data/delete/${createdId}`)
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

  it('POST /admin/match-player-data/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/match-player-data/create')
      .set(authHeader(accessToken))
      .send({
        userId: 'not-a-mongo-id',
        position: 'first',
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/match-player-data/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/match-player-data/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Match player data created successfully',
    });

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
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/match-player-data/findall → 200 camelCase list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/match-player-data/findall')
      .query({ limit: 50, page: 0, all: false })
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        data: expect.any(Array),
        total: expect.any(Number),
        page: 0,
        limit: 50,
      }),
    );

    const row = res.body.data.find(
      (item: { id: string }) => item.id === createdId,
    );
    expect(row).toEqual(
      expect.objectContaining({
        id: createdId,
        userId,
        matchId,
        roomType: RoomType.ONLINE_ROOM,
        isMaster: true,
        position: 1,
        finished: true,
        finishTimeSec: 88.5,
        xp: 100,
        coins: 50,
        driftScore: 1200,
        topSpeed: 180,
        nitroUsage: 3,
        crashes: 1,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
  });

  it('GET /admin/match-player-data/find/:id → 200 full document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/match-player-data/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        userId,
        matchId,
        isMaster: true,
        position: 1,
        finished: true,
        xp: 100,
        coins: 50,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/match-player-data/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/match-player-data/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/match-player-data/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/match-player-data/search')
      .query({ text: matchId, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        data: expect.any(Array),
        total: expect.any(Number),
        page: 0,
        limit: 10,
      }),
    );

    const row = res.body.data.find(
      (item: { id: string }) => item.id === createdId,
    );
    expect(row).toEqual(
      expect.objectContaining({
        id: createdId,
        userId,
        matchId,
        position: 1,
      }),
    );
  });

  it('PATCH /admin/match-player-data/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/match-player-data/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        position: 2,
        xp: 250,
        finished: false,
        dnfReason: DoNotFinishReason.DISCONNECTED,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Match player data updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/match-player-data/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        position: 2,
        xp: 250,
        finished: false,
        dnfReason: DoNotFinishReason.DISCONNECTED,
      }),
    );
  });

  it('PATCH /admin/match-player-data/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/match-player-data/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ xp: 'many', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/match-player-data/delete/:id → 200 and removes record', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/match-player-data/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Match player data deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/match-player-data/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
