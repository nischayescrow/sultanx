import { CarConfigService, keepDecalFlips } from './car-config.service';
import { AssetType } from '../assetData/schemas/assetData.schema';

describe('CarConfigService theme configs', () => {
  const userId = '507f1f77bcf86cd799439011';
  let service: CarConfigService;
  let repo: {
    findByUserId: jest.Mock;
    create: jest.Mock;
    updateById: jest.Mock;
  };
  let redis: {
    get: jest.Mock;
    set: jest.Mock;
    delPattern: jest.Mock;
    delLangKeys: jest.Mock;
  };
  let inventoryService: { findByUserIdMongoDoc: jest.Mock };
  let assetDataService: {
    isCompatible: jest.Mock;
  };

  beforeEach(() => {
    repo = {
      findByUserId: jest.fn().mockResolvedValue([]),
      findByUserCarSkin: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(async (payload) => ({
        _id: 'config-id',
        ...payload,
      })),
      updateById: jest.fn().mockImplementation(async (_id, payload) => ({
        _id,
        userId,
        carAssetId: 5,
        skinAssetId: 9,
        ...payload,
      })),
    };
    redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue('OK'),
      delPattern: jest.fn().mockResolvedValue(undefined),
      delLangKeys: jest.fn().mockResolvedValue(undefined),
    };
    inventoryService = {
      findByUserIdMongoDoc: jest.fn().mockResolvedValue({
        userId,
        eqpGlobalSkin: 9,
        ownCarSkins: [{ assetId: 9, isNew: false }],
        ownRims: [{ assetId: 3, isNew: false }],
      }),
    };
    assetDataService = {
      isCompatible: jest.fn().mockResolvedValue(true),
    };

    service = new CarConfigService(
      repo as never,
      redis as never,
      inventoryService as never,
      assetDataService as never,
    );
  });

  it('creates one record per car skin with current and default loadouts', async () => {
    await service.create({
      userId,
      carAssetId: 5,
      skinAssetId: 9,
      eqpRims: 3,
      eqpDecals: [{ decalAssetId: 4, location: 3, radius: 0.5, angle: 15 }],
    });

    expect(repo.create).toHaveBeenCalledWith({
      userId,
      carAssetId: 5,
      skinAssetId: 9,
      eqpRims: 3,
      eqpDecals: [{ decalAssetId: 4, location: 3, radius: 0.5, angle: 15 }],
      eqpExhaustFx: 0,
      eqpUnderglow: 0,
      eqpPlateNumber: null,
      eqpDriftTail: 0,
      eqpEngineSound: 0,
      eqpHornSound: 0,
      eqpPlateDecoration: 0,
      defaultConfig: {
        eqpRims: 3,
        eqpDecals: [{ decalAssetId: 4, location: 3, radius: 0.5, angle: 15 }],
        eqpExhaustFx: 0,
        eqpUnderglow: 0,
        eqpPlateNumber: null,
        eqpDriftTail: 0,
        eqpEngineSound: 0,
        eqpHornSound: 0,
        eqpPlateDecoration: 0,
      },
    });
  });

  it('stores eqpUnderglow as 0 even when the combo supplies an underglow id', async () => {
    await service.create({
      userId,
      carAssetId: 5,
      skinAssetId: 9,
      eqpRims: 3,
      eqpUnderglow: 1401,
      defaultConfig: {
        eqpRims: 3,
        eqpUnderglow: 1401,
      },
    });

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        eqpUnderglow: 0,
        eqpRims: 3,
        defaultConfig: expect.objectContaining({
          eqpUnderglow: 0,
          eqpRims: 3,
        }),
      }),
    );
  });

  it('rejects theme create when skinAssetId is missing', async () => {
    await expect(
      service.create({
        userId,
        carAssetId: 5,
        eqpRims: 3,
      }),
    ).rejects.toThrow(/requires a skinAssetId/);

    expect(repo.create).not.toHaveBeenCalled();
  });

  it('uses eqpCarSkins as selector and updates only that theme loadout', async () => {
    const config = {
      _id: 'config-id',
      userId,
      carAssetId: 5,
      skinAssetId: 9,
      defaultConfig: {},
    };
    repo.findByUserId.mockResolvedValue([config]);

    await service.updateByCarAssetId(userId, 5, {
      eqpCarSkins: 9,
      eqpRims: 3,
    });

    expect(assetDataService.isCompatible).toHaveBeenCalledWith(
      AssetType.CAR_SKIN,
      9,
      5,
    );
    expect(repo.updateById).toHaveBeenCalledWith('config-id', {
      eqpRims: 3,
    });
  });

  it('validates decal ownership by decalAssetId and stores placement data', async () => {
    const config = {
      _id: 'config-id',
      userId,
      carAssetId: 5,
      skinAssetId: 9,
      defaultConfig: {},
    };
    const placement = {
      decalAssetId: 4,
      location: 3,
      radius: 0.5,
      angle: 15,
    };
    repo.findByUserId.mockResolvedValue([config]);
    inventoryService.findByUserIdMongoDoc.mockResolvedValue({
      userId,
      eqpGlobalSkin: 9,
      ownCarSkins: [{ assetId: 9, isNew: false }],
      ownDecals: [{ assetId: 4, isNew: false }],
    });

    await service.updateByCarAssetId(userId, 5, {
      eqpCarSkins: 9,
      eqpDecals: [placement],
    });

    // Decal System #16: a positive radius reads as not flipped (the legacy sign)
    expect(repo.updateById).toHaveBeenCalledWith('config-id', {
      eqpDecals: [{ ...placement, flipped: false }],
    });
  });
});

describe('keepDecalFlips (Decal System #16 Flip, M16)', () => {
  const stored = [
    { decalAssetId: 2, location: 2, radius: -0.7, angle: 0, flipped: true },
    { decalAssetId: 3, location: 3, radius: 0.7, angle: 0, flipped: false },
  ];

  it('a legacy save says it with the radius sign: negative = flipped', () => {
    const next = keepDecalFlips(
      [
        { decalAssetId: 2, location: 2, radius: -0.7, angle: 0 },
        { decalAssetId: 3, location: 3, radius: 0.7, angle: 0 },
      ],
      stored,
    );
    expect(next[0]).toMatchObject({ flipped: true, radius: -0.7 });
    expect(next[1]).toMatchObject({ flipped: false, radius: 0.7 });
  });

  it('a sent `flipped` wins and sets the sign; a 0 radius keeps the stored flip', () => {
    const next = keepDecalFlips(
      [
        {
          decalAssetId: 2,
          location: 2,
          radius: -0.7,
          angle: 0,
          flipped: false,
        },
        { decalAssetId: 3, location: 3, radius: 0.7, angle: 0, flipped: true },
        { decalAssetId: 2, location: 2, radius: 0, angle: 0 },
        { decalAssetId: 9, location: 3, radius: 0, angle: 0 },
      ],
      stored,
    );
    expect(next[0]).toMatchObject({ flipped: false, radius: 0.7 });
    expect(next[1]).toMatchObject({ flipped: true, radius: -0.7 });
    expect(next[2].flipped).toBe(true);
    expect(next[3].flipped).toBe(false);
  });
});
