import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { GameDataService } from '../game-data/game-data.service';
import { RedisService } from '../redis/redis.service';
import { StoreController } from './store.controller';
import { StoreRepository } from './repositories/store.repository';
import { STORE_READ_ONLY_TEXT, StoreService } from './store.service';

/** BF68 item 18 (AI-020, AI-021): the old Store list is read-only. */
describe('StoreService / StoreController (old Store list)', () => {
  let service: StoreService;
  let controller: StoreController;
  const repo = {
    create: jest.fn(),
    update: jest.fn(),
    deleteById: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
    existsByGameDataId: jest.fn(),
  };
  const redis = { del: jest.fn(), delPattern: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [StoreController],
      providers: [
        StoreService,
        { provide: StoreRepository, useValue: repo },
        { provide: GameDataService, useValue: {} },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();
    service = module.get(StoreService);
    controller = module.get(StoreController);
  });

  it('create, update and delete are refused with a pointer to the Item catalog, and write nothing', async () => {
    for (const call of [
      () => controller.create(),
      () => controller.update('s1'),
      () => controller.delete('s1'),
      () => service.create(),
      () => service.updateById('s1'),
      () => service.deleteById('s1'),
    ]) {
      await expect(Promise.resolve().then(call)).rejects.toThrow(
        BadRequestException,
      );
      await expect(Promise.resolve().then(call)).rejects.toThrow(
        /Item catalog \(ADM-15\)/,
      );
    }
    expect(STORE_READ_ONLY_TEXT).toContain('read-only');
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.deleteById).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('the reads and the links Game Data and Car Grab use still work', async () => {
    repo.findAll.mockResolvedValue({ data: [], total: 0 });
    await expect(service.findAll(10, 0, false)).resolves.toMatchObject({
      total: 0,
    });
    repo.existsByGameDataId.mockResolvedValue(true);
    await expect(service.isLinkedByGameDataId(' g1 ')).resolves.toBe(true);
    expect(repo.existsByGameDataId).toHaveBeenCalledWith('g1');
  });
});
