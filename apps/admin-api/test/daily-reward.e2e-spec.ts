import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  AssetType,
  CurrencyType,
} from '../src/modules/asset-data/schemas/assetData.schema';
import { GameDataSource } from '../src/modules/game-data/schemas/gameData.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('DailyRewardModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;
  let assetDocId: string;
  let gameDataId: string;

  const suffix = `${Date.now()}`;
  const assetId = Number(`6${suffix.slice(-8)}`);
  const assetName = `E2E Daily Reward Asset ${suffix}`;
  const displayName = `E2E Daily Cycle ${suffix}`;

  function buildRewards(rewardIds: string[]) {
    return Array.from({ length: 7 }, (_, i) => ({
      date: `2026-08-${String(10 + i).padStart(2, '0')}T00:00:00.000Z`,
      rewardIds,
      rewardTitleText: `E2E Day ${i + 1}`,
      rewardAmtText: '50 Coins',
    }));
  }

  let createPayload: {
    isActive: boolean;
    startDate: string;
    endDate: string;
    displayName: string;
    rewards: ReturnType<typeof buildRewards>;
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
        quantity: 50,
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
    gameDataId = gameDataRow.id;

    createPayload = {
      isActive: false,
      startDate: '2026-08-10T00:00:00.000Z',
      endDate: '2026-08-16T23:59:59.000Z',
      displayName,
      rewards: buildRewards([gameDataId]),
    };
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/reward/daily-reward/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    if (gameDataId) {
      await request(app.getHttpServer())
        .delete(`/admin/game-data/delete/${gameDataId}`)
        .set(authHeader(accessToken));
    }
    if (assetDocId) {
      await request(app.getHttpServer())
        .delete(`/admin/asset-data/delete/${assetDocId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/reward/daily-reward/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/reward/daily-reward/create')
      .set(authHeader(accessToken))
      .send({
        displayName: 'Incomplete',
        rewards: [{ date: 'bad', rewardIds: [] }],
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/reward/daily-reward/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/reward/daily-reward/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Daily reward created successfully',
    });

    const searchRes = await request(app.getHttpServer())
      .get('/admin/reward/daily-reward/search')
      .query({ text: displayName, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchRes.status).toBe(200);
    const row = searchRes.body.data.find(
      (item: { displayName: string }) => item.displayName === displayName,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/reward/daily-reward/findall → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/reward/daily-reward/findall')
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
        displayName,
        isActive: false,
        rewards: expect.any(Array),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(row.rewards).toHaveLength(7);
    expect(typeof row.rewards[0].rewardTitleText).toBe('string');
    expect(typeof row.rewards[0].rewardAmtText).toBe('string');
  });

  it('GET /admin/reward/daily-reward/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/reward/daily-reward/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        displayName,
        isActive: false,
        rewards: expect.arrayContaining([
          expect.objectContaining({
            rewardTitleText: expect.objectContaining({
              en: 'E2E Day 1',
              ar: expect.any(String),
            }),
            rewardAmtText: expect.objectContaining({
              en: '50 Coins',
              ar: expect.any(String),
            }),
            rewardIds: [gameDataId],
          }),
        ]),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
    expect(res.body.data.rewards).toHaveLength(7);
  });

  it('GET /admin/reward/daily-reward/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/reward/daily-reward/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/reward/daily-reward/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/reward/daily-reward/search')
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
      }),
    );
  });

  it('PATCH /admin/reward/daily-reward/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedName = `${displayName} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/reward/daily-reward/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        displayName: updatedName,
        isActive: false,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Daily reward updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/reward/daily-reward/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        displayName: updatedName,
        isActive: false,
      }),
    );
  });

  it('PATCH /admin/reward/daily-reward/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/reward/daily-reward/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ isActive: 'yes', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/reward/daily-reward/delete/:id → 200', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/reward/daily-reward/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Daily reward deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/reward/daily-reward/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
