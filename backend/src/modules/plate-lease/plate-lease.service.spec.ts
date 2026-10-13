import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PlateLeaseService } from './plate-lease.service';
import { PlateLeaseRegistryRepository } from './repositories/plate-lease-registry.repository';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { CarConfigRepository } from '../car-config/repository/car-config.repository';
import { RedisService } from '../redis/redis.service';
import { AssetDataService } from '../assetData/assetData.service';
import { PlateLeaseSource } from './schemas/plate-lease-registry.schema';
import {
  AssetType,
  PlateOwnershipModel,
} from '../assetData/schemas/assetData.schema';
import { assetRefKey } from '../assetData/assetData.service';

describe('PlateLeaseService', () => {
  let service: PlateLeaseService;

  const mockRegistry = {
    findActiveByPlateAssetId: jest.fn(),
    findExpiredActive: jest.fn(),
    upsertActive: jest.fn(),
    deactivate: jest.fn(),
  };

  const mockInventory = {
    findByUserIdMongoDoc: jest.fn(),
    updateById: jest.fn(),
  };

  const mockCarConfig = {
    clearPlateEquip: jest.fn(),
    clearPlateFromOtherConfigs: jest.fn(),
    findByUserId: jest.fn(),
  };

  const mockRedis = {
    set: jest.fn(),
    delLangKeys: jest.fn(),
  };

  const mockAssetData = {
    fetchFullDocs: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlateLeaseService,
        { provide: PlateLeaseRegistryRepository, useValue: mockRegistry },
        { provide: PlayerInventoryService, useValue: mockInventory },
        { provide: CarConfigRepository, useValue: mockCarConfig },
        { provide: RedisService, useValue: mockRedis },
        { provide: AssetDataService, useValue: mockAssetData },
      ],
    }).compile();

    service = module.get(PlateLeaseService);
  });

  it('grants lease to inventory and registry', async () => {
    mockAssetData.fetchFullDocs.mockResolvedValue(
      new Map([
        [
          assetRefKey(AssetType.NUMBER_PLATE_NUMBER, 9001),
          {
            metaData: {
              plateOwnershipModel: PlateOwnershipModel.SEASONAL_LEASE,
            },
          },
        ],
      ]),
    );
    mockRegistry.findActiveByPlateAssetId.mockResolvedValue(null);
    mockInventory.findByUserIdMongoDoc.mockResolvedValue({
      _id: 'inv-1',
      ownPlateNumbers: [],
    });
    mockRegistry.upsertActive.mockResolvedValue({});

    const expiresAt = new Date('2099-06-01');

    const result = await service.grantLease({
      userId: 'user-1',
      plateAssetId: 9001,
      seasonId: 1,
      expiresAt,
      source: PlateLeaseSource.AUCTION,
    });

    expect(result.status).toBe(true);
    expect(mockInventory.updateById).toHaveBeenCalledWith(
      'inv-1',
      expect.objectContaining({
        ownPlateNumbers: [
          expect.objectContaining({
            assetId: 9001,
            expiresAt,
            seasonId: 1,
          }),
        ],
      }),
    );
    expect(mockRegistry.upsertActive).toHaveBeenCalled();
  });

  it('revokes lease and clears car equip', async () => {
    mockInventory.findByUserIdMongoDoc.mockResolvedValue({
      _id: 'inv-1',
      ownPlateNumbers: [{ assetId: 9001, isNew: false }],
    });
    mockCarConfig.clearPlateEquip.mockResolvedValue(1);
    mockCarConfig.findByUserId.mockResolvedValue([]);

    await service.revokeLease('user-1', 9001);

    expect(mockInventory.updateById).toHaveBeenCalled();
    expect(mockCarConfig.clearPlateEquip).toHaveBeenCalledWith('user-1', 9001);
    expect(mockRegistry.deactivate).toHaveBeenCalledWith(9001);
  });

  it('reclaims expired leases', async () => {
    mockRegistry.findExpiredActive.mockResolvedValue([
      { holderUserId: 'user-1', plateAssetId: 9001 },
    ]);
    mockInventory.findByUserIdMongoDoc.mockResolvedValue({
      _id: 'inv-1',
      ownPlateNumbers: [{ assetId: 9001, isNew: false }],
    });
    mockCarConfig.clearPlateEquip.mockResolvedValue(0);

    const result = await service.reclaimExpiredLeases(new Date());

    expect(result.reclaimed).toBe(1);
    expect(result.plateAssetIds).toEqual([9001]);
  });

  it('rejects grant when expiry is in the past', async () => {
    await expect(
      service.grantLease({
        userId: 'user-1',
        plateAssetId: 9001,
        seasonId: 1,
        expiresAt: new Date('2020-01-01'),
        source: PlateLeaseSource.ADMIN,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
