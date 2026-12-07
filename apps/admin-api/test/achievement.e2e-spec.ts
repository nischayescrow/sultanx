import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  Achievement,
  AchievementDocument,
  AchievementStatus,
} from '../src/modules/achievement/schemas/achievement.schema';
import { RequiredTask } from '../src/modules/achievement/types/required-task.type';
import {
  AssetType,
  CurrencyType,
} from '../src/modules/asset-data/schemas/assetData.schema';
import { GameDataSource } from '../src/modules/game-data/schemas/gameData.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('AchievementModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;
  let assetDocId: string;
  let rewardId: string;

  const suffix = `${Date.now()}`;
  const assetId = Number(`7${suffix.slice(-8)}`);
  const assetName = `E2E Achv Reward ${suffix}`;
  const achievementName = `E2E Achievement ${suffix}`;

  const createPayload = {
    name: achievementName,
    requiredTask: RequiredTask.WIN_DUELS,
    requiredAmount: 3,
    rewardId: '', // set in beforeAll
    status: AchievementStatus.ACTIVE,
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const assetRes = await request(app.getHttpServer())
      .post('/admin/asset-data/create')
      .set(authHeader(accessToken))
      .send({
        assetName,
        assetType: AssetType.CURRENCY,
        currencyType: CurrencyType.COIN,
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
        item.assetId === assetId && item.assetType === AssetType.CURRENCY,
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
      (item: { assetRefId: string }) => item.assetRefId === assetDocId,
    );
    expect(gameDataRow).toBeDefined();
    rewardId = gameDataRow.id;
    createPayload.rewardId = rewardId;
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/achievement/delete/${createdId}`)
        .set(authHeader(accessToken));
      // Hard-delete so leftover inactive rows don't break list enrichment
      // when their reward game-data is removed below.
      const achievementModel = app.get<Model<AchievementDocument>>(
        getModelToken(Achievement.name),
      );
      await achievementModel.deleteOne({ _id: createdId });
      createdId = '';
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

  it('POST /admin/achievement/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/achievement/create')
      .set(authHeader(accessToken))
      .send({
        name: 'Missing fields',
        requiredAmount: 'three',
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/achievement/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/achievement/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Achievement created successfully',
      id: expect.any(String),
    });
    expect(Types.ObjectId.isValid(res.body.id)).toBe(true);
    createdId = res.body.id;
  });

  it('GET /admin/achievement/search → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    // Search by unique name (avoid findAll over orphaned historical rows whose
    // reward game-data was deleted, which would 404 during list enrichment).
    const res = await request(app.getHttpServer())
      .get('/admin/achievement/search')
      .query({ text: achievementName, limit: 50, page: 0 })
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
        name: achievementName,
        requiredTask: RequiredTask.WIN_DUELS,
        requiredAmount: 3,
        rewardId: expect.anything(),
        rewardName: assetName,
        quantity: 100,
        status: AchievementStatus.ACTIVE,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(typeof row.name).toBe('string');
    expect(typeof row.requiredTask).toBe('string');
  });

  it('GET /admin/achievement/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/achievement/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        name: expect.objectContaining({
          en: achievementName,
          ar: expect.any(String),
        }),
        requiredTask: expect.objectContaining({
          en: RequiredTask.WIN_DUELS,
          ar: expect.any(String),
        }),
        requiredAmount: 3,
        quantity: 100,
        status: AchievementStatus.ACTIVE,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/achievement/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/achievement/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/achievement/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/achievement/search')
      .query({ text: achievementName, limit: 10, page: 0 })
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
        name: achievementName,
        requiredAmount: 3,
      }),
    );
  });

  it('PATCH /admin/achievement/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedName = `${achievementName} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/achievement/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        name: updatedName,
        requiredAmount: 10,
        requiredTask: RequiredTask.DRIFT_POINTS,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Achievement updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/achievement/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        name: expect.objectContaining({ en: updatedName }),
        requiredAmount: 10,
        requiredTask: expect.objectContaining({
          en: RequiredTask.DRIFT_POINTS,
        }),
      }),
    );
  });

  it('PATCH /admin/achievement/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/achievement/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ requiredAmount: 'ten', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/achievement/delete/:id → 200 disables (status INACTIVE)', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/achievement/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Achievement disabled successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/achievement/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        status: AchievementStatus.INACTIVE,
      }),
    );

    // Remove the soft-disabled doc so reward cleanup cannot orphan list rows.
    const achievementModel = app.get<Model<AchievementDocument>>(
      getModelToken(Achievement.name),
    );
    await achievementModel.deleteOne({ _id: createdId });
    createdId = '';
  });
});
