import { CanActivate, ExecutionContext, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { App } from 'supertest/types';
import type { FastifyRequest } from 'fastify';
import { PlayerInventoryController } from '../src/modules/player-inventory/player-inventory.controller';
import { PlayerInventoryService } from '../src/modules/player-inventory/player-inventory.service';
import { CarConfigController } from '../src/modules/car-config/car-config.controller';
import { CarConfigService } from '../src/modules/car-config/car-config.service';

const USER_ID = '507f1f77bcf86cd799439011';

/** Stands in for the global AuthGuard, which resolves req.user from the token. */
class StubAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest<FastifyRequest>().user = USER_ID;
    return true;
  }
}

/** DTO instances carry every optional key as undefined; drop them to compare. */
const defined = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(defined);
  if (value === null || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, defined(v)]),
  );
};

const asset = (assetId: number, assetName = 'Asset', isNew = false) => ({
  assetId,
  assetName,
  isNew,
});

const garagePayload = {
  owned_cars: [
    {
      ...asset(1, 'Starter'),
      eqpCarSkins: 21,
      eqpRims: 31,
      eqpDecals: [41, 42],
      eqpExhaustFx: 0,
      eqpUnderglow: 0,
      eqpPlateNumber: 0,
      eqpDriftTail: 0,
      eqpEngineSound: 0,
      eqpHornSound: 0,
    },
  ],
  owned_carSkins: [{ ...asset(21, 'Blue'), carAssetId: 1 }],
  owned_rims: [asset(31, 'Rim')],
  owned_decals: [asset(41, 'Decal'), asset(42, 'Decal 2', true)],
  owned_exhaustFx: [asset(81, 'Flame')],
  owned_titles: [asset(51, 'Rookie')],
  owned_playerEmotes: [asset(61, 'Wave')],
  equipped_car: 1,
  equipped_globalSkin: 21,
  equipped_title: 51,
  equipped_badges: { '1': asset(71, 'Badge'), '2': null, '3': null },
  equipped_playerEmotes: {
    '1': asset(61, 'Wave'),
    '2': null,
    '3': null,
    '4': null,
    '5': null,
  },
};

describe('Garage inventory + car-config (e2e)', () => {
  let app: NestFastifyApplication;

  const inventoryService = {
    findByUserId: jest.fn().mockResolvedValue({ data: garagePayload }),
    updateByUserId: jest
      .fn()
      .mockResolvedValue({ message: 'Inventory updated successfully' }),
    seed: jest.fn().mockResolvedValue({ message: 'seeded' }),
    seedEquippedItems: jest.fn().mockResolvedValue({ message: 'seeded' }),
  };

  const carConfigService = {
    updateByCarAssetId: jest
      .fn()
      .mockResolvedValue({ message: 'Car config updated successfully' }),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [PlayerInventoryController, CarConfigController],
      providers: [
        { provide: PlayerInventoryService, useValue: inventoryService },
        { provide: CarConfigService, useValue: carConfigService },
        { provide: APP_GUARD, useClass: StubAuthGuard },
      ],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );

    app.useGlobalPipes(
      new ValidationPipe({
        stopAtFirstError: true,
        forbidNonWhitelisted: true,
        transform: true,
        whitelist: true,
      }),
    );

    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    inventoryService.updateByUserId.mockClear();
    carConfigService.updateByCarAssetId.mockClear();
  });

  const http = () => request(app.getHttpServer() as App);

  const lastEquipCall = () => {
    const [userId, dto] = inventoryService.updateByUserId.mock.calls[0] as [
      string,
      unknown,
    ];
    return { userId, dto: defined(dto) };
  };

  describe('GET /inventory/user', () => {
    it('returns the whole garage in one call', async () => {
      const res = await http().get('/inventory/user');

      expect(res.status).toBe(200);
      expect(inventoryService.findByUserId).toHaveBeenCalledWith(USER_ID);
      expect(Object.keys(res.body.data)).toEqual(
        expect.arrayContaining([
          'owned_cars',
          'owned_carSkins',
          'owned_titles',
          'owned_exhaustFx',
          'equipped_car',
          'equipped_globalSkin',
          'equipped_badges',
          'equipped_playerEmotes',
        ]),
      );
    });

    it('shapes every owned item as { assetId, assetName, isNew }', async () => {
      const res = await http().get('/inventory/user');

      for (const [key, value] of Object.entries(res.body.data)) {
        if (key.startsWith('equipped_') || !Array.isArray(value)) continue;

        for (const item of value as Record<string, unknown>[]) {
          expect(typeof item.assetId).toBe('number');
          expect(typeof item.assetName).toBe('string');
          expect(typeof item.isNew).toBe('boolean');
        }
      }
    });

    it('embeds the per-car loadout inside owned_cars', async () => {
      const res = await http().get('/inventory/user');
      const [car] = res.body.data.owned_cars;

      expect(car).toMatchObject({
        assetId: 1,
        eqpCarSkins: 21,
        eqpRims: 31,
        eqpDecals: [41, 42],
        eqpExhaustFx: 0,
        eqpUnderglow: 0,
        eqpPlateNumber: 0,
        eqpDriftTail: 0,
        eqpEngineSound: 0,
        eqpHornSound: 0,
      });
    });

    it('tags car skins with the car they fit', async () => {
      const res = await http().get('/inventory/user');
      expect(res.body.data.owned_carSkins[0].carAssetId).toBe(1);
    });

    it('returns badge and emote slots as keyed containers', async () => {
      const res = await http().get('/inventory/user');

      expect(Object.keys(res.body.data.equipped_badges)).toEqual([
        '1',
        '2',
        '3',
      ]);
      expect(Object.keys(res.body.data.equipped_playerEmotes)).toEqual([
        '1',
        '2',
        '3',
        '4',
        '5',
      ]);
    });
  });

  describe('PATCH /inventory/user/update', () => {
    it('equips a single-slot asset', async () => {
      const res = await http()
        .patch('/inventory/user/update')
        .send({ equipped_title: 51 });

      expect(res.status).toBe(200);
      expect(lastEquipCall()).toEqual({
        userId: USER_ID,
        dto: { equipped_title: 51 },
      });
    });

    it('equips into badge and emote slots', async () => {
      const body = {
        equipped_badges: { '1': 71, '2': null },
        equipped_playerEmotes: { '5': 61 },
      };

      const res = await http().patch('/inventory/user/update').send(body);

      expect(res.status).toBe(200);
      expect(lastEquipCall()).toEqual({
        userId: USER_ID,
        dto: {
          equipped_badges: { '1': 71, '2': null },
          equipped_playerEmotes: { '5': 61 },
        },
      });
    });

    it('rejects unknown keys', async () => {
      const res = await http()
        .patch('/inventory/user/update')
        .send({ owned_cars: [1] });

      expect(res.status).toBe(400);
      expect(inventoryService.updateByUserId).not.toHaveBeenCalled();
    });

    it('rejects markSeen as an unknown key', async () => {
      const res = await http()
        .patch('/inventory/user/update')
        .send({ markSeen: { owned_decals: [42] } });

      expect(res.status).toBe(400);
      expect(inventoryService.updateByUserId).not.toHaveBeenCalled();
    });

    it('rejects a non-numeric equip value', async () => {
      const res = await http()
        .patch('/inventory/user/update')
        .send({ equipped_title: 'gold' });

      expect(res.status).toBe(400);
      expect(inventoryService.updateByUserId).not.toHaveBeenCalled();
    });

    it('rejects schema equip keys', async () => {
      const res = await http()
        .patch('/inventory/user/update')
        .send({ eqpTitle: 51 });

      expect(res.status).toBe(400);
      expect(inventoryService.updateByUserId).not.toHaveBeenCalled();
    });

    it('rejects an out-of-range badge slot', async () => {
      const res = await http()
        .patch('/inventory/user/update')
        .send({ equipped_badges: { '9': 71 } });

      expect(res.status).toBe(400);
      expect(inventoryService.updateByUserId).not.toHaveBeenCalled();
    });

    it('rejects an out-of-range emote slot', async () => {
      const res = await http()
        .patch('/inventory/user/update')
        .send({ equipped_playerEmotes: { '6': 61 } });

      expect(res.status).toBe(400);
      expect(inventoryService.updateByUserId).not.toHaveBeenCalled();
    });

    it('accepts car_configs loadout patches', async () => {
      const body = {
        car_configs: [
          {
            carAssetId: 1,
            eqpRims: 31,
            eqpCarSkins: 21,
            eqpDecals: [41, 42],
          },
          { carAssetId: 2, eqpUnderglow: 82 },
        ],
      };

      const res = await http().patch('/inventory/user/update').send(body);

      expect(res.status).toBe(200);
      expect(lastEquipCall()).toEqual({
        userId: USER_ID,
        dto: body,
      });
    });

    it('accepts top-level equipped_car', async () => {
      const body = { equipped_car: 1 };

      const res = await http().patch('/inventory/user/update').send(body);

      expect(res.status).toBe(200);
      expect(lastEquipCall()).toEqual({
        userId: USER_ID,
        dto: body,
      });
    });

    it('accepts top-level equipped_globalSkin', async () => {
      const body = { equipped_globalSkin: 21 };

      const res = await http().patch('/inventory/user/update').send(body);

      expect(res.status).toBe(200);
      expect(lastEquipCall()).toEqual({
        userId: USER_ID,
        dto: body,
      });
    });
  });

  describe('PATCH /car-config/update/car/:carAssetId', () => {
    it('updates the full accessory loadout of a car', async () => {
      const body = {
        eqpCarSkins: 21,
        eqpRims: 31,
        eqpDecals: [41, 42],
        eqpExhaustFx: 81,
        eqpUnderglow: 82,
        eqpPlateNumber: 84,
        eqpDriftTail: 85,
        eqpEngineSound: 86,
        eqpHornSound: 87,
      };

      const res = await http().patch('/car-config/update/car/1').send(body);

      expect(res.status).toBe(200);

      const [userId, carAssetId, dto] = carConfigService.updateByCarAssetId.mock
        .calls[0] as [string, number, unknown];

      expect(userId).toBe(USER_ID);
      expect(Number(carAssetId)).toBe(1);
      expect(defined(dto)).toEqual(body);
    });

    it('allows clearing a slot with 0', async () => {
      const res = await http()
        .patch('/car-config/update/car/1')
        .send({ eqpUnderglow: 0 });

      expect(res.status).toBe(200);
    });

    it('rejects client edits to server-owned fields', async () => {
      const res = await http()
        .patch('/car-config/update/car/1')
        .send({ userId: USER_ID, carAssetId: 1 });

      expect(res.status).toBe(400);
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });

    it('rejects a non-numeric slot value', async () => {
      const res = await http()
        .patch('/car-config/update/car/1')
        .send({ eqpRims: 'chrome' });

      expect(res.status).toBe(400);
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });
  });
});
