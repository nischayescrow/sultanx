import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  AssetRarity,
  AssetType,
} from '../src/modules/asset-data/schemas/assetData.schema';
import { GameDataSource } from '../src/modules/game-data/schemas/gameData.schema';
import { GameDataTrxnType } from '../src/modules/game-data-transaction/schemas/game-data-transaction.schema';
import {
  DevicePlatform,
  UserLiveStatus,
} from '../src/modules/user/schemas/user.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('GameDataTransactionModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;
  let userId: string;

  const suffix = `${Date.now()}`;
  const assetName = `E2E GDT Asset ${suffix}`;
  const assetId = Number(`7${suffix.slice(-8)}`);

  let createPayload: Record<string, unknown>;

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const userRes = await request(app.getHttpServer())
      .post('/admin/user/create')
      .set(authHeader(accessToken))
      .send({
        firstName: `E2EGdt${suffix}`,
        lastName: `User${suffix.slice(-4)}`,
        avatarId: 1,
        liveStatus: UserLiveStatus.OFFLINE,
        primaryPlatform: DevicePlatform.ANDROID,
        totalCoins: 50,
        totalTickets: 2,
        totalXp: 10,
        level: 1,
      });

    expect(userRes.status).toBe(201);
    userId = userRes.body.userId;

    createPayload = {
      userId,
      source: GameDataSource.STORE_SYSTEM,
      assetName,
      assetType: AssetType.DRIFT_TRAIL,
      assetId,
      assetDescription: `E2E GDT description ${suffix}`,
      rarity: AssetRarity.COMMON,
      quantity: 2,
      transactionType: GameDataTrxnType.CREDIT,
      isConsumable: false,
      isTradable: true,
    };
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/game-data-transaction/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    if (userId) {
      await request(app.getHttpServer())
        .delete(`/admin/user/delete/${userId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/game-data-transaction/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/game-data-transaction/create')
      .set(authHeader(accessToken))
      .send({
        userId: 'not-a-mongo-id',
        quantity: 0,
        assetType: 'not_real',
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/game-data-transaction/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/game-data-transaction/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Game data transaction created successfully',
    });

    const searchRes = await request(app.getHttpServer())
      .get('/admin/game-data-transaction/search')
      .query({ text: assetName, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchRes.status).toBe(200);
    const row = searchRes.body.data.find(
      (item: { assetName: string; userId: string }) =>
        item.assetName === assetName && item.userId === userId,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/game-data-transaction/findall → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/game-data-transaction/findall')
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
        source: GameDataSource.STORE_SYSTEM,
        assetName,
        assetType: AssetType.DRIFT_TRAIL,
        assetId,
        quantity: 2,
        transactionType: GameDataTrxnType.CREDIT,
        isConsumable: false,
        isTradable: true,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(typeof row.assetName).toBe('string');
  });

  it('GET /admin/game-data-transaction/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/game-data-transaction/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        userId,
        source: GameDataSource.STORE_SYSTEM,
        assetName: expect.objectContaining({
          en: assetName,
          ar: expect.any(String),
        }),
        assetType: AssetType.DRIFT_TRAIL,
        assetId,
        quantity: 2,
        transactionType: GameDataTrxnType.CREDIT,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/game-data-transaction/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/game-data-transaction/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/game-data-transaction/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/game-data-transaction/search')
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
        userId,
        assetName,
        assetId,
      }),
    );
  });

  it('PATCH /admin/game-data-transaction/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedName = `${assetName} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/game-data-transaction/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        assetName: updatedName,
        quantity: 5,
        transactionType: GameDataTrxnType.DEBIT,
        rarity: AssetRarity.EPIC,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Game data transaction updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/game-data-transaction/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        assetName: expect.objectContaining({ en: updatedName }),
        quantity: 5,
        transactionType: GameDataTrxnType.DEBIT,
        rarity: AssetRarity.EPIC,
      }),
    );
  });

  it('PATCH /admin/game-data-transaction/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/game-data-transaction/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ quantity: 0, unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/game-data-transaction/delete/:id → 200 and removes record', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/game-data-transaction/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Game data transaction deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/game-data-transaction/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
