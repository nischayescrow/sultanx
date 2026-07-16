import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  DevicePlatform,
  UserAccStatus,
  UserLiveStatus,
} from '../src/modules/user/schemas/user.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('UserModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const firstName = `E2EUser${suffix}`;
  const lastName = `Test${suffix.slice(-4)}`;

  const createPayload = {
    firstName,
    lastName,
    avatarId: 1,
    liveStatus: UserLiveStatus.OFFLINE,
    primaryPlatform: DevicePlatform.ANDROID,
    totalCoins: 50,
    totalTickets: 2,
    totalXp: 10,
    level: 1,
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/user/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/user/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/user/create')
      .set(authHeader(accessToken))
      .send({
        firstName: 123,
        totalCoins: 'many',
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/user/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/user/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'User created successfully',
      userId: expect.any(String),
    });
    expect(Types.ObjectId.isValid(res.body.userId)).toBe(true);
    createdId = res.body.userId;
  });

  it('GET /admin/user/findAll → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/user/findAll')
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
        firstName,
        lastName,
        avatarId: createPayload.avatarId,
        liveStatus: UserLiveStatus.OFFLINE,
        accStatus: UserAccStatus.ACTIVE,
        primaryPlatform: DevicePlatform.ANDROID,
        totalCoins: createPayload.totalCoins,
        totalTickets: createPayload.totalTickets,
        totalXp: createPayload.totalXp,
        level: createPayload.level,
        rankText: expect.any(String),
        createdAt: expect.any(String),
      }),
    );
  });

  it('GET /admin/user/find/:id → 200 full document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/user/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        firstName,
        lastName,
        avatarId: createPayload.avatarId,
        liveStatus: UserLiveStatus.OFFLINE,
        accStatus: UserAccStatus.ACTIVE,
        primaryPlatform: DevicePlatform.ANDROID,
        totalCoins: createPayload.totalCoins,
        levelTarget: expect.any(Number),
        tutorialProgress: expect.any(Number),
        rankText: expect.any(String),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/user/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/user/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/user/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/user/search')
      .query({ text: firstName, limit: 10, page: 0 })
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
        firstName,
        lastName,
        totalCoins: createPayload.totalCoins,
      }),
    );
  });

  it('PATCH /admin/user/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedFirstName = `${firstName}Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/user/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        firstName: updatedFirstName,
        totalCoins: 999,
        liveStatus: UserLiveStatus.ONLINE,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'User updated successfully',
      data: expect.objectContaining({
        id: createdId,
        firstName: updatedFirstName,
        totalCoins: 999,
        liveStatus: UserLiveStatus.ONLINE,
      }),
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/user/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        firstName: updatedFirstName,
        totalCoins: 999,
        liveStatus: UserLiveStatus.ONLINE,
      }),
    );
  });

  it('PATCH /admin/user/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/user/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ totalCoins: 'many', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/user/delete/:id → 200 soft-deletes', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/user/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'User deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/user/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        accStatus: UserAccStatus.DELETED,
        liveStatus: UserLiveStatus.OFFLINE,
      }),
    );

    createdId = '';
  });
});
