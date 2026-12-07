import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { DeleteAccReqStatus } from '../src/modules/delete-acc-req/schemas/delete-acc-req.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('DeleteAccReqModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let userId: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const firstName = `DelAcc${suffix}`;
  const deleteAt = '2026-12-31T00:00:00.000Z';

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const userRes = await request(app.getHttpServer())
      .post('/admin/user/create')
      .set(authHeader(accessToken))
      .send({
        firstName,
        lastName: 'Req',
      });

    expect(userRes.status).toBe(201);
    userId = userRes.body.userId;
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/delete-acc-req/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    if (userId) {
      await request(app.getHttpServer())
        .delete(`/admin/user/delete/${userId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/delete-acc-req/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/delete-acc-req/create')
      .set(authHeader(accessToken))
      .send({
        userId: 'not-valid',
        deleteAt: 'bad-date',
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/delete-acc-req/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/delete-acc-req/create')
      .set(authHeader(accessToken))
      .send({
        userId,
        deleteAt,
        status: DeleteAccReqStatus.PENDING,
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Account deletion request created successfully',
    });

    const byUser = await request(app.getHttpServer())
      .get(`/admin/delete-acc-req/user/${userId}`)
      .set(authHeader(accessToken));

    expect(byUser.status).toBe(200);
    expect(byUser.body.data.length).toBeGreaterThanOrEqual(1);
    const row = byUser.body.data.find(
      (item: { userId: string; status: string }) =>
        item.userId === userId && item.status === DeleteAccReqStatus.PENDING,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/delete-acc-req/findall → 200 camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/delete-acc-req/findall')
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
        userName: expect.stringContaining(firstName),
        status: DeleteAccReqStatus.PENDING,
        deleteAt: expect.any(String),
        requestedAt: expect.any(String),
      }),
    );
  });

  it('GET /admin/delete-acc-req/find/:id → 200 full document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/delete-acc-req/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        userId,
        userName: expect.any(String),
        status: DeleteAccReqStatus.PENDING,
        deleteAt: expect.any(String),
        requestedAt: expect.any(String),
        deletedAt: null,
        cancelledAt: null,
      }),
    });
  });

  it('GET /admin/delete-acc-req/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/delete-acc-req/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/delete-acc-req/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/delete-acc-req/search')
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
        status: DeleteAccReqStatus.PENDING,
      }),
    );
  });

  it('PATCH /admin/delete-acc-req/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/delete-acc-req/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        status: DeleteAccReqStatus.CANCELLED,
        cancelledAt: '2026-07-16T12:00:00.000Z',
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Account deletion request updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/delete-acc-req/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        status: DeleteAccReqStatus.CANCELLED,
        cancelledAt: expect.any(String),
      }),
    );
  });

  it('PATCH /admin/delete-acc-req/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/delete-acc-req/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ status: 'nope', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/delete-acc-req/delete/:id → 200', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/delete-acc-req/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Account deletion request deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/delete-acc-req/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
