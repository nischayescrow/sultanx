import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { UpdateRequired } from '../src/modules/client-config/schemas/client-config.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('ClientConfigModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const clientBuildVersion = Number(`8${suffix.slice(-8)}`);
  const maintenanceMessage = `E2E config ok ${suffix}`;

  const createPayload = {
    clientBuildVersion,
    updateRequired: UpdateRequired.NOT_REQUIRED,
    underMaintenance: {
      currentStatus: false,
      upcomingStatus: false,
      message: maintenanceMessage,
    },
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/client-config/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/client-config/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/client-config/create')
      .set(authHeader(accessToken))
      .send({
        clientBuildVersion: 'not-a-number',
        updateRequired: 99,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/client-config/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/client-config/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Config created successfully',
    });

    const searchRes = await request(app.getHttpServer())
      .get('/admin/client-config/search')
      .query({ text: String(clientBuildVersion), limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchRes.status).toBe(200);
    const row = searchRes.body.data.find(
      (item: { clientBuildVersion: number }) =>
        item.clientBuildVersion === clientBuildVersion,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/client-config/search (no text) → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/client-config/search')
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
        clientBuildVersion,
        updateRequired: UpdateRequired.NOT_REQUIRED,
        underMaintenance: expect.objectContaining({
          currentStatus: false,
          upcomingStatus: false,
          message: maintenanceMessage,
        }),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(typeof row.underMaintenance.message).toBe('string');
  });

  it('GET /admin/client-config/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/client-config/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        clientBuildVersion,
        updateRequired: UpdateRequired.NOT_REQUIRED,
        underMaintenance: expect.objectContaining({
          currentStatus: false,
          upcomingStatus: false,
          message: expect.objectContaining({
            en: maintenanceMessage,
            ar: expect.any(String),
          }),
        }),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/client-config/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/client-config/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/client-config/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/client-config/search')
      .query({ text: String(clientBuildVersion), limit: 10, page: 0 })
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
        clientBuildVersion,
        updateRequired: UpdateRequired.NOT_REQUIRED,
      }),
    );
  });

  it('GET /admin/client-config/get/version/:version → 200', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/client-config/get/version/${clientBuildVersion}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        clientBuildVersion,
      }),
    });
  });

  it('PATCH /admin/client-config/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedMessage = `${maintenanceMessage} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/client-config/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        updateRequired: UpdateRequired.UPDATE_REQUIRED,
        underMaintenance: {
          message: updatedMessage,
        },
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Config updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/client-config/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        updateRequired: UpdateRequired.UPDATE_REQUIRED,
        underMaintenance: expect.objectContaining({
          message: expect.objectContaining({ en: updatedMessage }),
        }),
      }),
    );
  });

  it('PATCH /admin/client-config/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/client-config/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ clientBuildVersion: 'bad', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/client-config/delete/:id → 200', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/client-config/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Config deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/client-config/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
