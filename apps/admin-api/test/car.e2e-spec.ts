import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { AssetType } from '../src/modules/asset-data/schemas/assetData.schema';
import { CarStatus } from '../src/modules/car/schemas/car.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('CarModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;
  let assetDocId: string;

  const suffix = `${Date.now()}`;
  const assetId = Number(`9${suffix.slice(-8)}`);
  const carName = `E2E Car ${suffix}`;

  const createPayload = {
    name: carName,
    topSpeed: 180,
    breaking: 70,
    fuel: 100,
    unlockedAtLevel: 1,
    assetId,
    status: CarStatus.ACTIVE,
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);
  }, 120_000);

  afterAll(async () => {
    if (assetDocId) {
      await request(app.getHttpServer())
        .delete(`/admin/asset-data/delete/${assetDocId}`)
        .set(authHeader(accessToken));
    }
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/car/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/car/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/car/create')
      .set(authHeader(accessToken))
      .send({
        name: 'Missing required fields',
        topSpeed: 'fast',
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/car/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/car/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Car created successfully',
    });

    const searchRes = await request(app.getHttpServer())
      .get('/admin/car/search')
      .query({ text: carName, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchRes.status).toBe(200);
    const row = searchRes.body.data.find(
      (item: { name: string; assetId: number }) =>
        item.name === carName && item.assetId === assetId,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/car/findall → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/car/findall')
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
        name: carName,
        topSpeed: createPayload.topSpeed,
        breaking: createPayload.breaking,
        fuel: createPayload.fuel,
        unlockedAtLevel: createPayload.unlockedAtLevel,
        assetId,
        status: CarStatus.ACTIVE,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(typeof row.name).toBe('string');
  });

  it('GET /admin/car/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/car/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        name: expect.objectContaining({
          en: carName,
          ar: expect.any(String),
        }),
        topSpeed: createPayload.topSpeed,
        breaking: createPayload.breaking,
        fuel: createPayload.fuel,
        unlockedAtLevel: createPayload.unlockedAtLevel,
        assetId,
        status: CarStatus.ACTIVE,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/car/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/car/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/car/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/car/search')
      .query({ text: carName, limit: 10, page: 0 })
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
        name: carName,
        assetId,
        topSpeed: createPayload.topSpeed,
      }),
    );
  });

  it('PATCH /admin/car/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedName = `${carName} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/car/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        name: updatedName,
        topSpeed: 220,
        status: CarStatus.NOTACTIVE,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Car updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/car/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        name: expect.objectContaining({ en: updatedName }),
        topSpeed: 220,
        status: CarStatus.NOTACTIVE,
      }),
    );
  });

  it('PATCH /admin/car/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/car/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ topSpeed: 'fast', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/car/delete/:id → 400 when linked asset data exists', async () => {
    expect(createdId).toBeDefined();

    // CAR_MODEL assets require an existing car with the same assetId.
    const assetRes = await request(app.getHttpServer())
      .post('/admin/asset-data/create')
      .set(authHeader(accessToken))
      .send({
        assetName: `E2E Car Model ${suffix}`,
        assetType: AssetType.CAR_MODEL,
        assetId,
        isActive: true,
      });

    expect(assetRes.status).toBe(201);

    const searchAsset = await request(app.getHttpServer())
      .get('/admin/asset-data/search')
      .query({ text: String(assetId), limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchAsset.status).toBe(200);
    const assetRow = searchAsset.body.data.find(
      (item: { assetId: number; assetType: string }) =>
        item.assetId === assetId && item.assetType === AssetType.CAR_MODEL,
    );
    expect(assetRow).toBeDefined();
    assetDocId = assetRow.id;

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/car/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(400);
    expect(deleteRes.body.message).toBe(
      'Asset data is linked to this car. Delete the linked asset data first, then delete the car.',
    );
  });

  it('DELETE /admin/car/delete/:id → 200 after linked asset data is removed', async () => {
    expect(createdId).toBeDefined();
    expect(assetDocId).toBeDefined();

    const deleteAssetRes = await request(app.getHttpServer())
      .delete(`/admin/asset-data/delete/${assetDocId}`)
      .set(authHeader(accessToken));

    expect(deleteAssetRes.status).toBe(200);
    assetDocId = '';

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/car/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Car deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/car/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
