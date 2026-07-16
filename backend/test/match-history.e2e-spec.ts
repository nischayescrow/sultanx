import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { GameModeStatus } from '../src/modules/gamemode/schemas/gameMode.schema';
import { MatchStatus } from '../src/modules/match-history/schemas/match-history.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('MatchHistoryModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;
  let gameModeId: string;

  const suffix = `${Date.now()}`;
  const roomId = `e2e-room-${suffix}`;
  const startedAt = '2026-07-16T10:00:00.000Z';

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const modeRes = await request(app.getHttpServer())
      .post('/admin/gamemode/create')
      .set(authHeader(accessToken))
      .send({
        name: `E2E MH Mode ${suffix}`,
        identity: `e2e_mh_mode_${suffix}`,
        purpose: `E2E match-history purpose ${suffix}`,
        map: 'e2e-mh-track',
        players: 4,
        status: GameModeStatus.ACTIVE,
      });

    expect(modeRes.status).toBe(201);
    expect(Types.ObjectId.isValid(modeRes.body.id)).toBe(true);
    gameModeId = modeRes.body.id;
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/match-history/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    if (gameModeId) {
      await request(app.getHttpServer())
        .delete(`/admin/gamemode/delete/${gameModeId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/match-history/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/match-history/create')
      .set(authHeader(accessToken))
      .send({
        roomId: 'missing-fields',
        gameMode: 'not-a-mongo-id',
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/match-history/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/match-history/create')
      .set(authHeader(accessToken))
      .send({
        roomId,
        gameMode: gameModeId,
        startedAt,
        status: MatchStatus.CREATED,
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual(
      expect.objectContaining({
        message: 'Match created successfully',
        data: expect.objectContaining({
          id: expect.any(String),
          roomId,
          gameMode: gameModeId,
          status: MatchStatus.CREATED,
        }),
      }),
    );
    expect(Types.ObjectId.isValid(res.body.data.id)).toBe(true);
    createdId = res.body.data.id;
  });

  it('GET /admin/match-history/findall → 200 camelCase list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/match-history/findall')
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
        roomId,
        gameMode: gameModeId,
        status: MatchStatus.CREATED,
        startedAt: expect.any(String),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
  });

  it('GET /admin/match-history/find/:id → 200 full document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/match-history/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        roomId,
        gameMode: gameModeId,
        status: MatchStatus.CREATED,
        startedAt: expect.any(String),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/match-history/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/match-history/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/match-history/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/match-history/search')
      .query({ text: roomId, limit: 10, page: 0 })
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
        roomId,
        gameMode: gameModeId,
      }),
    );
  });

  it('PATCH /admin/match-history/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const endedAt = '2026-07-16T10:30:00.000Z';
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/match-history/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        status: MatchStatus.COMPLETED,
        endedAt,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual(
      expect.objectContaining({
        message: 'Match history updated successfully',
        data: expect.objectContaining({
          id: createdId,
          status: MatchStatus.COMPLETED,
        }),
      }),
    );

    const findRes = await request(app.getHttpServer())
      .get(`/admin/match-history/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        status: MatchStatus.COMPLETED,
        endedAt: expect.any(String),
      }),
    );
  });

  it('PATCH /admin/match-history/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/match-history/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ status: 99, unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/match-history/delete/:id → 200 and removes record', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/match-history/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Match deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/match-history/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
