import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AssetDataService } from '../asset-data/asset-data.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { CarService } from './car.service';
import { CarRepository } from './repositories/car.repository';

describe('CarService', () => {
  let service: CarService;
  const repo = {
    findById: jest.fn(),
    update: jest.fn(),
  };
  const redis = {
    del: jest.fn(),
    delPattern: jest.fn(),
    get: jest.fn(),
    set: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CarService,
        { provide: CarRepository, useValue: repo },
        { provide: AssetDataService, useValue: {} },
        { provide: LocalizationService, useValue: {} },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    service = module.get<CarService>(CarService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('updateById: the asset id is permanent (BF68 item 17)', () => {
    beforeEach(() => {
      repo.findById.mockResolvedValue({ _id: 'c1', assetId: 12 });
      repo.update.mockResolvedValue({ _id: 'c1', assetId: 12 });
    });

    it('refuses another asset id and changes nothing', async () => {
      await expect(
        service.updateById('c1', { assetId: 13 } as never),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.updateById('c1', { assetId: 13 } as never),
      ).rejects.toThrow('cannot be changed');
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('the same asset id passes (the edit form sends it back)', async () => {
      await expect(
        service.updateById('c1', { assetId: 12, status: 1 } as never),
      ).resolves.toEqual({ message: 'Car updated successfully' });
      expect(repo.update).toHaveBeenCalledTimes(1);
    });

    it('an edit without an asset id passes', async () => {
      await expect(
        service.updateById('c1', { status: 1 } as never),
      ).resolves.toEqual({ message: 'Car updated successfully' });
    });
  });
});
