import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { GameModeStatus } from '../src/modules/gamemode/schemas/gameMode.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('GamemodeModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const createPayload = {
    name: `E2E Mode ${suffix}`,
    identity: `e2e_mode_${suffix}`,
    purpose: `E2E purpose ${suffix}`,
    map: 'e2e-track',
    players: 4,
    status: GameModeStatus.ACTIVE,
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/gamemode/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/gamemode/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/gamemode/create')
      .set(authHeader(accessToken))
      .send({
        name: 'Missing required fields',
        players: 0,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/gamemode/create → 201 and returns id', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/gamemode/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual(
      expect.objectContaining({
        message: 'Game mode created successfully',
        id: expect.any(String),
      }),
    );
    expect(Types.ObjectId.isValid(res.body.id)).toBe(true);

    createdId = res.body.id;
  });

  it('GET /admin/gamemode/findall → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/gamemode/findall')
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
        name: createPayload.name,
        identity: createPayload.identity,
        purpose: createPayload.purpose,
        map: createPayload.map,
        players: createPayload.players,
        status: createPayload.status,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(typeof row.name).toBe('string');
    expect(typeof row.purpose).toBe('string');
  });

  it('GET /admin/gamemode/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/gamemode/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        name: expect.objectContaining({
          en: createPayload.name,
          ar: expect.any(String),
        }),
        identity: createPayload.identity,
        purpose: expect.objectContaining({
          en: createPayload.purpose,
          ar: expect.any(String),
        }),
        map: createPayload.map,
        players: createPayload.players,
        status: createPayload.status,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/gamemode/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/gamemode/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/gamemode/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/gamemode/search')
      .query({ text: createPayload.identity, limit: 10, page: 0 })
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
        name: createPayload.name,
        identity: createPayload.identity,
        purpose: createPayload.purpose,
      }),
    );
  });

  it('PATCH /admin/gamemode/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedName = `${createPayload.name} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/gamemode/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        name: updatedName,
        players: 8,
        status: GameModeStatus.NOTACTIVE,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Game mode updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/gamemode/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        name: expect.objectContaining({ en: updatedName }),
        players: 8,
        status: GameModeStatus.NOTACTIVE,
      }),
    );
  });

  it('PATCH /admin/gamemode/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/gamemode/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ players: 0, unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/gamemode/delete/:id → 200 then 404 on find', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/gamemode/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Game mode deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/gamemode/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);
    createdId = '';
  });
});
