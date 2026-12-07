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
      eqpExhaustFx: null,
      eqpUnderglow: null,
      eqpPlateNumber: null,
      eqpDriftTail: null,
      eqpEngineSound: null,
      eqpHornSound: null,
      eqpPlateDecoration: null,
      defaultConfig: {
        eqpRims: 3,
        eqpDecals: [{ decalAssetId: 4, location: 3, radius: 0.5, angle: 15 }],
        eqpExhaustFx: null,
        eqpUnderglow: null,
        eqpPlateNumber: null,
        eqpDriftTail: null,
        eqpEngineSound: null,
        eqpHornSound: null,
        eqpPlateDecoration: null,
      },
      slotEmptyNull: true,
    });
  });

  it('stores eqpUnderglow empty (null) even when the combo supplies an underglow id', async () => {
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
        eqpUnderglow: null,
        eqpRims: 3,
        defaultConfig: expect.objectContaining({
          eqpUnderglow: null,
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
      slotEmptyNull: true,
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
      slotEmptyNull: true,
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

  describe('BF9: asset id 0 is a real item, null / -1 = empty', () => {
    const config = {
      _id: 'config-id',
      userId,
      carAssetId: 5,
      skinAssetId: 9,
      defaultConfig: {},
      slotEmptyNull: true,
    };
    const ownsTrail0 = {
      userId,
      eqpGlobalSkin: 9,
      ownCarSkins: [{ assetId: 9, isNew: false }],
      ownDriftTails: [{ assetId: 0, isNew: false }],
      ownUnderglows: [{ assetId: 4, isNew: false }],
    };

    beforeEach(() => repo.findByUserId.mockResolvedValue([config]));

    it('equips an owned asset 0 as 0', async () => {
      inventoryService.findByUserIdMongoDoc.mockResolvedValue(ownsTrail0);
      await service.updateByCarAssetId(userId, 5, {
        eqpCarSkins: 9,
        eqpDriftTail: 0,
      });
      expect(repo.updateById).toHaveBeenCalledWith('config-id', {
        eqpDriftTail: 0,
      });
    });

    it('empties a slot with null or -1', async () => {
      inventoryService.findByUserIdMongoDoc.mockResolvedValue(ownsTrail0);
      await service.updateByCarAssetId(userId, 5, {
        eqpCarSkins: 9,
        eqpDriftTail: null,
        eqpUnderglow: -1,
      });
      expect(repo.updateById).toHaveBeenCalledWith('config-id', {
        eqpDriftTail: null,
        eqpUnderglow: null,
      });
    });

    it('reads a 0 the player does not own as an older build emptying the slot', async () => {
      inventoryService.findByUserIdMongoDoc.mockResolvedValue(ownsTrail0);
      await service.updateByCarAssetId(userId, 5, {
        eqpCarSkins: 9,
        eqpUnderglow: 0,
      });
      expect(repo.updateById).toHaveBeenCalledWith('config-id', {
        eqpUnderglow: null,
      });
    });

    it('still refuses an unowned item other than 0', async () => {
      inventoryService.findByUserIdMongoDoc.mockResolvedValue(ownsTrail0);
      await expect(
        service.updateByCarAssetId(userId, 5, {
          eqpCarSkins: 9,
          eqpDriftTail: 3,
        }),
      ).rejects.toThrow(/do not own/);
      expect(repo.updateById).not.toHaveBeenCalled();
    });

    it('checks ownership of decal asset 0 (DEC-001)', async () => {
      inventoryService.findByUserIdMongoDoc.mockResolvedValue(ownsTrail0);
      await expect(
        service.updateByCarAssetId(userId, 5, {
          eqpCarSkins: 9,
          eqpDecals: [{ decalAssetId: 0, location: 2, radius: 1, angle: 0 }],
        }),
      ).rejects.toThrow(/do not own/);
    });

    it('the kit install keeps a kit item with asset id 0 and leaves the rest empty', async () => {
      const createInSession = jest.fn().mockResolvedValue(true);
      (repo as unknown as Record<string, jest.Mock>).createInSession =
        createInSession;
      await service.createKitConfigInSession(
        userId,
        5,
        9,
        { eqpDriftTail: 0, eqpRims: 5011, eqpDecals: [] },
        null,
      );
      const row = createInSession.mock.calls[0][0];
      expect(row.eqpDriftTail).toBe(0);
      expect(row.defaultConfig.eqpDriftTail).toBe(0);
      expect(row.eqpRims).toBe(5011);
      expect(row.eqpUnderglow).toBeNull();
      expect(row.defaultConfig.eqpHornSound).toBeNull();
      expect(row.slotEmptyNull).toBe(true);
    });

    it('a write to a pre-BF9 row (0 = empty, no mark) turns its other 0s into null and marks it', async () => {
      repo.findByUserId.mockResolvedValue([
        {
          _id: 'config-id',
          userId,
          carAssetId: 5,
          skinAssetId: 9,
          eqpRims: 0,
          eqpUnderglow: 4,
          eqpDriftTail: 0,
          eqpHornSound: 0,
          defaultConfig: { eqpRims: 0, eqpExhaustFx: 0, eqpUnderglow: 4 },
        },
      ]);
      inventoryService.findByUserIdMongoDoc.mockResolvedValue(ownsTrail0);
      await service.updateByCarAssetId(userId, 5, {
        eqpCarSkins: 9,
        eqpDriftTail: 0,
      });
      expect(repo.updateById).toHaveBeenCalledWith('config-id', {
        eqpDriftTail: 0,
        eqpRims: null,
        eqpHornSound: null,
        'defaultConfig.eqpRims': null,
        'defaultConfig.eqpExhaustFx': null,
        slotEmptyNull: true,
      });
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
