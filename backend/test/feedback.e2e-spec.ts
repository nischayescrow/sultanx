import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader } from './helpers/auth.helper';

describe('FeedbackModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let adminUserId: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const description = `E2E feedback ${suffix}`;

  const createPayload = {
    rating: 4,
    description,
  };

  beforeAll(async () => {
    app = await createE2eApp();

    const email = process.env.E2E_ADMIN_EMAIL ?? 'e2e.admin@driftgame.test';
    const password = process.env.E2E_ADMIN_PASSWORD ?? 'E2eAdminPass123!';

    let loginRes = await request(app.getHttpServer())
      .post('/admin/auth/login/email')
      .send({ email, password });

    if (loginRes.status === 401) {
      await request(app.getHttpServer()).post('/admin/auth/signup/email').send({
        email,
        password,
        first_name: 'E2E',
        last_name: 'Admin',
      });

      loginRes = await request(app.getHttpServer())
        .post('/admin/auth/login/email')
        .send({ email, password });
    }

    expect(loginRes.status).toBe(200);
    accessToken = loginRes.body.access_token;
    adminUserId = loginRes.body.data.id;
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/feedback/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/feedback/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/feedback/create')
      .set(authHeader(accessToken))
      .send({
        rating: 99,
        description: 123,
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/feedback/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/feedback/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Feedback created successfully',
    });

    const byUser = await request(app.getHttpServer())
      .get(`/admin/feedback/get/user/${adminUserId}`)
      .set(authHeader(accessToken));

    expect(byUser.status).toBe(200);
    const row = byUser.body.data.find(
      (item: { description: string }) => item.description === description,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/feedback/search (empty text) → 200 findAll camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/feedback/search')
      .query({ limit: 50, page: 0 })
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
        userId: adminUserId,
        rating: createPayload.rating,
        description,
        userName: expect.any(String),
        questions: expect.any(Array),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
  });

  it('GET /admin/feedback/find/:id → 200 full document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/feedback/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        userId: adminUserId,
        rating: createPayload.rating,
        description,
        userName: expect.any(String),
        questions: expect.any(Array),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/feedback/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/feedback/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/feedback/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/feedback/search')
      .query({ text: description, limit: 10, page: 0 })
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
        description,
        rating: createPayload.rating,
      }),
    );
  });

  it('PATCH /admin/feedback/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedDescription = `${description} updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/feedback/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        rating: 5,
        description: updatedDescription,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Feedback updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/feedback/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        rating: 5,
        description: updatedDescription,
      }),
    );
  });

  it('PATCH /admin/feedback/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/feedback/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ rating: 99, unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/feedback/delete/:id → 200', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/feedback/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Feedback deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/feedback/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
