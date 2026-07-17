import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { AssetType } from '../src/modules/asset-data/schemas/assetData.schema';
import { GameDataSource } from '../src/modules/game-data/schemas/gameData.schema';
import { PlayerLevelStatus } from '../src/modules/playerlevel/schemas/playerLevel.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('PlayerlevelModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;
  let assetDocId: string;
  let rewardId: string;

  const suffix = `${Date.now()}`;
  const assetId = Number(`8${suffix.slice(-8)}`);
  const level = Number(`9${suffix.slice(-5)}`);
  const displayName = `E2E Level ${suffix}`;
  const assetName = `E2E PL Reward ${suffix}`;

  let createPayload: {
    level: number;
    xpToLevel: number;
    displayName: string;
    rewardId: string;
    status: PlayerLevelStatus;
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const assetRes = await request(app.getHttpServer())
      .post('/admin/asset-data/create')
      .set(authHeader(accessToken))
      .send({
        assetName,
        assetType: AssetType.XP,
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
        item.assetId === assetId && item.assetType === AssetType.XP,
    );
    expect(assetRow).toBeDefined();
    assetDocId = assetRow.id;

    const gameDataRes = await request(app.getHttpServer())
      .post('/admin/game-data/create')
      .set(authHeader(accessToken))
      .send({
        source: GameDataSource.REWARD_SYSTEM,
        assetRefId: assetDocId,
        quantity: 100,
        isActive: true,
      });

    expect(gameDataRes.status).toBe(201);

    const searchGameData = await request(app.getHttpServer())
      .get('/admin/game-data/search')
      .query({ text: assetDocId, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchGameData.status).toBe(200);
    const gameDataRow = searchGameData.body.data.find(
      (item: { assetRefId: string; quantity: number }) =>
        item.assetRefId === assetDocId && item.quantity === 100,
    );
    expect(gameDataRow).toBeDefined();
    rewardId = gameDataRow.id;

    createPayload = {
      level,
      xpToLevel: 1500,
      displayName,
      rewardId,
      status: PlayerLevelStatus.ACTIVE,
    };
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/playerlevel/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    if (rewardId) {
      await request(app.getHttpServer())
        .delete(`/admin/game-data/delete/${rewardId}`)
        .set(authHeader(accessToken));
    }
    if (assetDocId) {
      await request(app.getHttpServer())
        .delete(`/admin/asset-data/delete/${assetDocId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/playerlevel/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/playerlevel/create')
      .set(authHeader(accessToken))
      .send({
        displayName: 'Missing required fields',
        level: 'high',
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/playerlevel/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/playerlevel/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Player level created successfully',
    });

    const searchRes = await request(app.getHttpServer())
      .get('/admin/playerlevel/search')
      .query({ text: displayName, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchRes.status).toBe(200);
    const row = searchRes.body.data.find(
      (item: { displayName: string; level: number }) =>
        item.displayName === displayName && item.level === level,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/playerlevel/findall → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/playerlevel/findall')
      .query({ limit: 10_000, page: 0 })
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        data: expect.any(Array),
        total: expect.any(Number),
        page: 0,
        limit: 10_000,
      }),
    );

    const row = res.body.data.find(
      (item: { id: string }) => item.id === createdId,
    );
    expect(row).toEqual(
      expect.objectContaining({
        id: createdId,
        level,
        displayName,
        xpToLevel: createPayload.xpToLevel,
        rewardId,
        rewardName: assetName,
        quantity: 100,
        status: PlayerLevelStatus.ACTIVE,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(typeof row.displayName).toBe('string');
  });

  it('GET /admin/playerlevel/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/playerlevel/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        level,
        displayName: expect.objectContaining({
          en: displayName,
          ar: expect.any(String),
        }),
        xpToLevel: createPayload.xpToLevel,
        rewardId,
        status: PlayerLevelStatus.ACTIVE,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/playerlevel/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/playerlevel/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/playerlevel/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/playerlevel/search')
      .query({ text: displayName, limit: 10, page: 0 })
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
        displayName,
        level,
        xpToLevel: createPayload.xpToLevel,
        rewardId,
      }),
    );
  });

  it('PATCH /admin/playerlevel/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedName = `${displayName} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/playerlevel/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        displayName: updatedName,
        xpToLevel: 2500,
        status: PlayerLevelStatus.NOTACTIVE,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Player level updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/playerlevel/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        displayName: expect.objectContaining({ en: updatedName }),
        xpToLevel: 2500,
        status: PlayerLevelStatus.NOTACTIVE,
      }),
    );
  });

  it('PATCH /admin/playerlevel/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/playerlevel/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ xpToLevel: 'lots', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/playerlevel/delete/:id → 200 and removes record', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/playerlevel/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Player level deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/playerlevel/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
