import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { Language } from '../src/types/common.type';
import {
  AccelerationPaddle,
  GameControlType,
  GameFPS,
  GameQuality,
  GameSetting,
  GameSettingDocument,
  ShadowResolution,
  SpeedUnit,
  SwitchStatus,
  TextureResolution,
  Transmission,
} from '../src/modules/game-setting/schemas/game-setting.schema';
import { User, UserDocument } from '../src/modules/user/schemas/user.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('GameSettingModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let userId: string;
  let createdSettingId: string;

  const suffix = `${Date.now()}`;

  const createPayload = {
    gameplay: {
      speedUnit: SpeedUnit.KMP,
      showMinimap: SwitchStatus.ON,
      language: Language.ENGLISH,
    },
    controls: {
      accelerationPaddle: AccelerationPaddle.PROGRRESSIVE,
      transmission: Transmission.AUTOMATIC,
      sensitivity: 75,
      charLookSensitivity: 75,
      charCameraSensitivity: 75,
      gameControlType: GameControlType.STEERING,
      driftTunning: {
        forwardGrip: 1,
        steeringGrip: 0.75,
        steeringAngle: 0.75,
        dynamicSteeringGrip: SwitchStatus.OFF,
      },
    },
    graphics: {
      graphicsQuality: GameQuality.HIGH,
      resolution: 50,
      gameFPS: GameFPS.HIGH,
      textureResolution: TextureResolution.HIGH,
      shadowResolution: ShadowResolution.HIGH,
      toneMap: SwitchStatus.OFF,
      lut: SwitchStatus.OFF,
      bloom: SwitchStatus.OFF,
      vignet: SwitchStatus.OFF,
      fps: SwitchStatus.OFF,
    },
    sound: {
      master: 50,
      music: 50,
      sfx: 50,
      engine: 50,
    },
  };

  async function findSettingIdByUserId(
    targetUserId: string,
  ): Promise<string | undefined> {
    const gameSettingModel = app.get<Model<GameSettingDocument>>(
      getModelToken(GameSetting.name),
    );
    const doc = await gameSettingModel
      .findOne({ userId: targetUserId })
      .select({ _id: 1 })
      .lean();
    return doc ? String(doc._id) : undefined;
  }

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);

    // Insert a user fixture directly so we start without an auto-created setting
    // (UserService.create always seeds DefaultGameSetting).
    const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
    const user = await userModel.create({
      firstName: `E2E GS ${suffix}`,
      lastName: 'User',
    });
    userId = String(user._id);
  }, 120_000);

  afterAll(async () => {
    if (userId) {
      await request(app.getHttpServer())
        .delete(`/admin/game-setting/delete/user/${userId}`)
        .set(authHeader(accessToken));

      const userModel = app.get<Model<UserDocument>>(getModelToken(User.name));
      await userModel.findByIdAndDelete(userId);
    }
    await closeE2eApp(app);
  });

  it('POST /admin/game-setting/create/:userId → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post(`/admin/game-setting/create/${userId}`)
      .set(authHeader(accessToken))
      .send({
        sound: { master: 'loud' },
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/game-setting/create/:userId → 404 on unknown user', async () => {
    const missingUserId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .post(`/admin/game-setting/create/${missingUserId}`)
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(404);
  });

  it('POST /admin/game-setting/create/:userId → 201', async () => {
    const res = await request(app.getHttpServer())
      .post(`/admin/game-setting/create/${userId}`)
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Game setting created successfully',
    });

    createdSettingId = (await findSettingIdByUserId(userId))!;
    expect(Types.ObjectId.isValid(createdSettingId)).toBe(true);

    const gameSettingModel = app.get<Model<GameSettingDocument>>(
      getModelToken(GameSetting.name),
    );
    const doc = await gameSettingModel.findById(createdSettingId).lean();
    expect(doc).toEqual(
      expect.objectContaining({
        gameplay: expect.objectContaining({
          speedUnit: createPayload.gameplay.speedUnit,
          showMinimap: createPayload.gameplay.showMinimap,
          language: createPayload.gameplay.language,
        }),
        sound: expect.objectContaining({
          master: createPayload.sound.master,
          music: createPayload.sound.music,
          sfx: createPayload.sound.sfx,
          engine: createPayload.sound.engine,
        }),
      }),
    );
  });

  it('POST /admin/game-setting/create/:userId → 400 when setting already exists', async () => {
    expect(createdSettingId).toBeDefined();

    const res = await request(app.getHttpServer())
      .post(`/admin/game-setting/create/${userId}`)
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/game-setting/delete/:id → 400 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .delete(`/admin/game-setting/delete/${missingId}`)
      .set(authHeader(accessToken));

    // Service throws BadRequestException (not NotFoundException)
    expect(res.status).toBe(400);
  });

  it('DELETE /admin/game-setting/delete/:id → 200', async () => {
    expect(createdSettingId).toBeDefined();

    const res = await request(app.getHttpServer())
      .delete(`/admin/game-setting/delete/${createdSettingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Game setting deleted successfully',
    });

    expect(await findSettingIdByUserId(userId)).toBeUndefined();
    createdSettingId = '';
  });

  it('DELETE /admin/game-setting/delete/user/:userId → 200', async () => {
    const createRes = await request(app.getHttpServer())
      .post(`/admin/game-setting/create/${userId}`)
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(createRes.status).toBe(201);
    createdSettingId = (await findSettingIdByUserId(userId))!;
    expect(createdSettingId).toBeDefined();

    const res = await request(app.getHttpServer())
      .delete(`/admin/game-setting/delete/user/${userId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Game setting deleted successfully',
    });

    expect(await findSettingIdByUserId(userId)).toBeUndefined();
    createdSettingId = '';
  });

  it('DELETE /admin/game-setting/delete/user/:userId → 400 when missing', async () => {
    const res = await request(app.getHttpServer())
      .delete(`/admin/game-setting/delete/user/${userId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(400);
  });
});
