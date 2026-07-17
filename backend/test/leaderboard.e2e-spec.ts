import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { LeaderboardPeriod } from '../src/modules/leaderboard/schemas/leaderboard.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('LeaderboardModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let userId: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const firstName = `LbUser${suffix}`;
  const highScore = 9_999_999;

  const createPayload = {
    period: LeaderboardPeriod.ALL_TIME,
    totalDriftScore: highScore,
    totalXp: 42,
    matchesPlayed: 7,
    wins: 2,
  };

  async function searchByUserId(id: string) {
    return request(app.getHttpServer())
      .get('/admin/leaderboard/search')
      .query({ text: id, limit: 50, page: 0 })
      .set(authHeader(accessToken));
  }

  async function deleteLeaderboardsForUser(id: string) {
    const searchRes = await searchByUserId(id);
    if (searchRes.status !== 200) {
      return;
    }

    for (const row of searchRes.body.data as { id: string }[]) {
      await request(app.getHttpServer())
        .delete(`/admin/leaderboard/delete/${row.id}`)
        .set(authHeader(accessToken));
    }
  }

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const userRes = await request(app.getHttpServer())
      .post('/admin/user/create')
      .set(authHeader(accessToken))
      .send({
        firstName,
        lastName: 'Board',
      });

    expect(userRes.status).toBe(201);
    userId = userRes.body.userId;

    // User create seeds leaderboards; free the global ALL_TIME slot for create CRUD.
    const seeded = await searchByUserId(userId);
    expect(seeded.status).toBe(200);

    const globalAllTime = seeded.body.data.find(
      (item: {
        userId: string;
        period: number;
        gameMode: string | null;
      }) =>
        String(item.userId) === userId &&
        item.period === LeaderboardPeriod.ALL_TIME &&
        (item.gameMode === null || item.gameMode === undefined),
    );
    expect(globalAllTime).toBeDefined();

    const delSeed = await request(app.getHttpServer())
      .delete(`/admin/leaderboard/delete/${globalAllTime.id}`)
      .set(authHeader(accessToken));
    expect(delSeed.status).toBe(200);
  }, 120_000);

  afterAll(async () => {
    if (userId) {
      await deleteLeaderboardsForUser(userId);
      await request(app.getHttpServer())
        .delete(`/admin/user/delete/${userId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/leaderboard/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/leaderboard/create')
      .set(authHeader(accessToken))
      .send({
        userId: 'not-valid-object-id-type',
        period: 99,
        totalDriftScore: 'many',
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/leaderboard/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/leaderboard/create')
      .set(authHeader(accessToken))
      .send({
        userId,
        ...createPayload,
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Leaderboard record created successfully',
    });

    const searchRes = await searchByUserId(userId);
    expect(searchRes.status).toBe(200);

    const row = searchRes.body.data.find(
      (item: {
        userId: string;
        period: number;
        totalDriftScore: number;
        gameMode: string | null;
      }) =>
        String(item.userId) === userId &&
        item.period === LeaderboardPeriod.ALL_TIME &&
        item.totalDriftScore === highScore &&
        (item.gameMode === null || item.gameMode === undefined),
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = String(row.id);
  });

  it('GET /admin/leaderboard/findall → 200 camelCase list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/leaderboard/findall')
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
        userName: expect.any(String),
        gameMode: null,
        period: LeaderboardPeriod.ALL_TIME,
        totalDriftScore: highScore,
        totalXp: createPayload.totalXp,
        matchesPlayed: createPayload.matchesPlayed,
        wins: createPayload.wins,
        leaderboardScore: highScore,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
  });

  it('GET /admin/leaderboard/find/:id → 200 full document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/leaderboard/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        userId,
        gameMode: null,
        period: LeaderboardPeriod.ALL_TIME,
        totalDriftScore: highScore,
        totalXp: createPayload.totalXp,
        matchesPlayed: createPayload.matchesPlayed,
        wins: createPayload.wins,
        leaderboardScore: highScore,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/leaderboard/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/leaderboard/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/leaderboard/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await searchByUserId(userId);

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
      (item: { id: string }) => String(item.id) === createdId,
    );
    expect(row).toEqual(
      expect.objectContaining({
        id: expect.anything(),
        userId: expect.anything(),
        userName: expect.stringContaining(firstName),
        period: LeaderboardPeriod.ALL_TIME,
        totalDriftScore: highScore,
      }),
    );
  });

  it('PATCH /admin/leaderboard/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/leaderboard/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        totalDriftScore: highScore + 1,
        totalXp: 99,
        wins: 5,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      status: true,
      message: 'Leaderboard record updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/leaderboard/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        totalDriftScore: highScore + 1,
        totalXp: 99,
        wins: 5,
      }),
    );
  });

  it('PATCH /admin/leaderboard/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/leaderboard/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ totalDriftScore: 'many', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/leaderboard/delete/:id → 200 and then 404', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/leaderboard/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Leaderboard record deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/leaderboard/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);
    createdId = '';
  });
});
