import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  AssetRarity,
  AssetType,
} from '../src/modules/asset-data/schemas/assetData.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('AssetDataModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const assetId = Number(`5${suffix.slice(-8)}`);
  const assetName = `E2E Asset ${suffix}`;

  const createPayload = {
    assetName,
    assetType: AssetType.DRIFT_TRAIL,
    assetId,
    description: `E2E description ${suffix}`,
    rarity: AssetRarity.COMMON,
    isActive: true,
    metaData: { parentAssetId: 7 },
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/asset-data/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/asset-data/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/asset-data/create')
      .set(authHeader(accessToken))
      .send({
        assetName: 'Broken',
        assetType: 'not_real',
        assetId: 'many',
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/asset-data/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/asset-data/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Asset data created successfully',
    });

    const searchRes = await request(app.getHttpServer())
      .get('/admin/asset-data/search')
      .query({ text: String(assetId), limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchRes.status).toBe(200);
    const row = searchRes.body.data.find(
      (item: { assetId: number; assetType: string }) =>
        item.assetId === assetId && item.assetType === AssetType.DRIFT_TRAIL,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/asset-data/findall → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/asset-data/findall')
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
        assetName,
        assetType: AssetType.DRIFT_TRAIL,
        assetId,
        description: createPayload.description,
        rarity: AssetRarity.COMMON,
        isActive: true,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(typeof row.assetName).toBe('string');
  });

  it('GET /admin/asset-data/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/asset-data/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        assetName: expect.objectContaining({
          en: assetName,
          ar: expect.any(String),
        }),
        assetType: AssetType.DRIFT_TRAIL,
        assetId,
        description: expect.objectContaining({
          en: createPayload.description,
          ar: expect.any(String),
        }),
        rarity: AssetRarity.COMMON,
        isActive: true,
        metaData: { parentAssetId: 7 },
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/asset-data/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/asset-data/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/asset-data/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/asset-data/search')
      .query({ text: assetName, limit: 10, page: 0 })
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
        assetName,
        assetId,
      }),
    );
  });

  it('PATCH /admin/asset-data/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedName = `${assetName} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/asset-data/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        assetName: updatedName,
        rarity: AssetRarity.EPIC,
        isActive: false,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Asset data updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/asset-data/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        assetName: expect.objectContaining({ en: updatedName }),
        rarity: AssetRarity.EPIC,
        isActive: false,
      }),
    );
  });

  it('PATCH /admin/asset-data/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/asset-data/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ assetId: 'many', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/asset-data/delete/:id → 400 when linked game data exists', async () => {
    expect(createdId).toBeDefined();

    const gameDataRes = await request(app.getHttpServer())
      .post('/admin/game-data/create')
      .set(authHeader(accessToken))
      .send({
        source: 0,
        assetRefId: createdId,
        quantity: 1,
        isActive: true,
      });

    expect(gameDataRes.status).toBe(201);

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/asset-data/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(400);
    expect(deleteRes.body.message).toBe(
      'Game data is linked to this asset. Delete the linked game data first, then delete the asset data.',
    );

    const searchGameData = await request(app.getHttpServer())
      .get('/admin/game-data/search')
      .query({ text: createdId, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchGameData.status).toBe(200);
    const gameDataRow = searchGameData.body.data.find(
      (item: { assetRefId: string }) => item.assetRefId === createdId,
    );
    expect(gameDataRow).toBeDefined();

    await request(app.getHttpServer())
      .delete(`/admin/game-data/delete/${gameDataRow.id}`)
      .set(authHeader(accessToken));
  });

  it('DELETE /admin/asset-data/delete/:id → 200', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/asset-data/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Asset data deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/asset-data/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
