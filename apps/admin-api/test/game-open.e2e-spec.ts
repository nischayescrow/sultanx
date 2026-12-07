import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('GameOpenModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let userId: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const firstName = `GoUser${suffix}`;
  const lastOpenedAt = '2026-07-16T10:30:00.000Z';
  const updatedOpenedAt = '2026-07-17T11:45:00.000Z';

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const userRes = await request(app.getHttpServer())
      .post('/admin/user/create')
      .set(authHeader(accessToken))
      .send({
        firstName,
        lastName: 'Open',
      });

    expect(userRes.status).toBe(201);
    userId = userRes.body.userId;
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/game-open/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    if (userId) {
      await request(app.getHttpServer())
        .delete(`/admin/user/delete/${userId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/game-open/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/game-open/create')
      .set(authHeader(accessToken))
      .send({
        userId: 'not-valid',
        lastOpenedAt: 'bad-date',
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/game-open/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/game-open/create')
      .set(authHeader(accessToken))
      .send({
        userId,
        lastOpenedAt,
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Game open log created successfully',
    });

    const byUser = await request(app.getHttpServer())
      .get(`/admin/game-open/user/${userId}`)
      .set(authHeader(accessToken));

    expect(byUser.status).toBe(200);
    expect(byUser.body.data.length).toBeGreaterThanOrEqual(1);
    const row = byUser.body.data.find(
      (item: { userId: string; lastOpenedAt: string }) =>
        item.userId === userId && item.lastOpenedAt === lastOpenedAt,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/game-open/findall → 200 camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/game-open/findall')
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
        lastOpenedAt,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
  });

  it('GET /admin/game-open/find/:id → 200 full document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/game-open/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        userId,
        lastOpenedAt,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/game-open/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/game-open/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/game-open/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/game-open/search')
      .query({ text: userId, limit: 10, page: 0 })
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
        lastOpenedAt,
      }),
    );
  });

  it('PATCH /admin/game-open/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/game-open/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        lastOpenedAt: updatedOpenedAt,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Game open log updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/game-open/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        lastOpenedAt: updatedOpenedAt,
      }),
    );
  });

  it('PATCH /admin/game-open/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/game-open/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ lastOpenedAt: 'bad-date', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/game-open/delete/:id → 200 and then 404', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/game-open/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Game open log deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/game-open/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);
    createdId = '';
  });
});
