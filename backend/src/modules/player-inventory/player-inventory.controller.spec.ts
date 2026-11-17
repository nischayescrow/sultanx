import { Test, TestingModule } from '@nestjs/testing';
import type { FastifyRequest } from 'fastify';
import { PlayerInventoryController } from './player-inventory.controller';
import { PlayerInventoryService } from './player-inventory.service';
import { UserService } from '../user/user.service';
import { GarageEquipService } from './garage-equip.service';

const USER_ID = '507f1f77bcf86cd799439011';

describe('PlayerInventoryController', () => {
  let controller: PlayerInventoryController;

  const service = {
    findByUserId: jest.fn().mockResolvedValue({ data: {} }),
    findOtherPlayerProfile: jest.fn().mockResolvedValue({ data: {} }),
    updateByUserId: jest
      .fn()
      .mockResolvedValue({ message: 'Inventory updated successfully' }),
    seed: jest.fn().mockResolvedValue({ ok: true }),
    seedEquippedItems: jest.fn().mockResolvedValue({ ok: true }),
  };

  const req = { user: USER_ID } as unknown as FastifyRequest;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PlayerInventoryController],
      providers: [{ provide: PlayerInventoryService, useValue: service }, { provide: UserService, useValue: { isAdmin: jest.fn() } }, { provide: GarageEquipService, useValue: {} }],
    }).compile();

    controller = module.get<PlayerInventoryController>(
      PlayerInventoryController,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('reads the garage for the authenticated user', async () => {
    await controller.findByUserId(req, {});
    expect(service.findByUserId).toHaveBeenCalledWith(
      USER_ID,
      undefined,
      undefined,
    );
  });

  it('forwards optional fields query to the service', async () => {
    await controller.findByUserId(req, {
      fields: 'equipped_character,equipped_car',
    });

    expect(service.findByUserId).toHaveBeenCalledWith(
      USER_ID,
      undefined,
      'equipped_character,equipped_car',
    );
  });

  it('reads another player profile by playerId', async () => {
    await controller.findOtherPlayerProfile(req, '1000000001');
    expect(service.findOtherPlayerProfile).toHaveBeenCalledWith(
      USER_ID,
      '1000000001',
    );
  });

  it('forwards the equip payload for the authenticated user', async () => {
    const dto = { equipped_character: 4 };

    const res = await controller.updateByUserId(req, dto);

    expect(service.updateByUserId).toHaveBeenCalledWith(USER_ID, dto);
    expect(res.message).toContain('updated');
  });

  it('forwards car_configs on user update', async () => {
    const dto = { car_configs: [{ eqpCarSkins: 21, eqpRims: 3 }] };

    await controller.updateByUserId(req, dto);

    expect(service.updateByUserId).toHaveBeenCalledWith(USER_ID, dto);
  });

  it('seeds inventories', async () => {
    await controller.seed();
    expect(service.seed).toHaveBeenCalled();
  });

  it('seeds equipped items', async () => {
    await controller.seedEquipe();
    expect(service.seedEquippedItems).toHaveBeenCalled();
  });
});
