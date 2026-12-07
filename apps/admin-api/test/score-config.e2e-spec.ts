import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { GameModeStatus } from '../src/modules/gamemode/schemas/gameMode.schema';
import { ScoreConfigStatus } from '../src/modules/score-config/schemas/score-config.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('ScoreConfigModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let gameModeId: string;
  let createdId: string;
  let secondConfigId: string;

  const suffix = `${Date.now()}`;

  const createPayload = {
    gameMode: '', // set in beforeAll
    version: 1,
    status: ScoreConfigStatus.ACTIVE,
    driftPointsPerExp: 500,
    softCurrencyRatio: 0.1,
    enablePlayTime: false,
    enableMatchResult: true,
    enableWinStreak: true,
    enableFirstMatchOfDay: true,
    enableChallengeExp: false,
    winStreakTiers: [
      { minWins: 2, exp: 5 },
      { minWins: 3, exp: 10 },
    ],
    inputCaps: {
      maxDriftScore: 500000,
      maxPeakSpeed: 400,
      maxLongestDriftSec: 600,
      maxPlayTimeSec: 900,
    },
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    const modeRes = await request(app.getHttpServer())
      .post('/admin/gamemode/create')
      .set(authHeader(accessToken))
      .send({
        name: `E2E Score Mode ${suffix}`,
        identity: `e2e_score_mode_${suffix}`,
        purpose: `E2E score-config purpose ${suffix}`,
        map: 'e2e-score-track',
        players: 2,
        status: GameModeStatus.ACTIVE,
      });

    expect(modeRes.status).toBe(201);
    expect(Types.ObjectId.isValid(modeRes.body.id)).toBe(true);
    gameModeId = modeRes.body.id;
    createPayload.gameMode = gameModeId;
  }, 120_000);

  afterAll(async () => {
    for (const id of [secondConfigId, createdId]) {
      if (!id) continue;
      await request(app.getHttpServer())
        .delete(`/admin/score-config/delete/${id}`)
        .set(authHeader(accessToken));
    }
    if (gameModeId) {
      await request(app.getHttpServer())
        .delete(`/admin/gamemode/delete/${gameModeId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/score-config/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/score-config/create')
      .set(authHeader(accessToken))
      .send({
        gameMode: 'not-an-id',
        status: 'draft',
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/score-config/create → 201 and returns id', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/score-config/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual(
      expect.objectContaining({
        message: 'Score config created successfully',
        id: expect.any(String),
      }),
    );
    expect(Types.ObjectId.isValid(res.body.id)).toBe(true);
    createdId = res.body.id;
  });

  it('GET /admin/score-config/search (no text) → 200 camelCase list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/score-config/search')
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
        gameMode: gameModeId,
        gameModeName: `E2E Score Mode ${suffix}`,
        version: 1,
        status: ScoreConfigStatus.ACTIVE,
        driftPointsPerExp: 500,
        softCurrencyRatio: 0.1,
        enablePlayTime: false,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
  });

  it('GET /admin/score-config/find/:id → 200 full document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/score-config/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        gameMode: gameModeId,
        gameModeName: `E2E Score Mode ${suffix}`,
        status: ScoreConfigStatus.ACTIVE,
        winStreakTiers: expect.arrayContaining([
          expect.objectContaining({ minWins: 2, exp: 5 }),
        ]),
        inputCaps: expect.objectContaining({
          maxDriftScore: 500000,
          maxPeakSpeed: 400,
        }),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/score-config/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/score-config/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/score-config/search → 200 matching by gameMode id', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/score-config/search')
      .query({ text: gameModeId, limit: 10, page: 0 })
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
        gameMode: gameModeId,
        status: ScoreConfigStatus.ACTIVE,
      }),
    );
  });

  it('GET /admin/score-config/active/:gameModeId → 200 active constants', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/score-config/active/${gameModeId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        gameMode: gameModeId,
        status: ScoreConfigStatus.ACTIVE,
        driftPointsPerExp: 500,
        softCurrencyRatio: 0.1,
      }),
    });
  });

  it('PATCH /admin/score-config/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/score-config/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        matchWinExp: 45,
        enablePlayTime: true,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Score config updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/score-config/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        matchWinExp: 45,
        enablePlayTime: true,
        status: ScoreConfigStatus.ACTIVE,
      }),
    );
  });

  it('enforces only one ACTIVE config per gameMode', async () => {
    expect(createdId).toBeDefined();

    const createRes = await request(app.getHttpServer())
      .post('/admin/score-config/create')
      .set(authHeader(accessToken))
      .send({
        ...createPayload,
        version: 2,
        status: ScoreConfigStatus.ACTIVE,
        driftPointsPerExp: 750,
      });

    expect(createRes.status).toBe(201);
    secondConfigId = createRes.body.id;

    const firstRes = await request(app.getHttpServer())
      .get(`/admin/score-config/find/${createdId}`)
      .set(authHeader(accessToken));
    const secondRes = await request(app.getHttpServer())
      .get(`/admin/score-config/find/${secondConfigId}`)
      .set(authHeader(accessToken));
    const activeRes = await request(app.getHttpServer())
      .get(`/admin/score-config/active/${gameModeId}`)
      .set(authHeader(accessToken));

    expect(firstRes.body.data.status).toBe(ScoreConfigStatus.INACTIVE);
    expect(secondRes.body.data.status).toBe(ScoreConfigStatus.ACTIVE);
    expect(activeRes.body.data).toEqual(
      expect.objectContaining({
        gameMode: gameModeId,
        driftPointsPerExp: 750,
        version: 2,
      }),
    );
  });

  it('PATCH /admin/score-config/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/score-config/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ softCurrencyRatio: 'bad', unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/score-config/delete/:id → 200', async () => {
    expect(secondConfigId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/score-config/delete/${secondConfigId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Score config deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/score-config/find/${secondConfigId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);
    secondConfigId = '';
  });
});
