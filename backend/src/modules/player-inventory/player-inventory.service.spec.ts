import { defaultPlateAsset } from './starter-loadout';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';
import { UpdatePlayerInventoryDto } from './dto/create-player-inventory.dto';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { UserService } from '../user/user.service';
import { AssetDataService } from '../assetData/assetData.service';
import { GameDataService } from '../gameData/gameData.service';
import { RedisService } from '../redis/redis.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { CarConfigService } from '../car-config/car-config.service';
import { CarService } from '../car/car.service';
import { QueueService } from '../queue/queue.service';
import { SocketService } from '../socket/socket.service';
import { LocalizationService } from '../localization/localization.service';
import { AssetType, AssetRarity } from '../assetData/schemas/assetData.schema';
import { DecalLocation } from '../car-config/schema/car-config.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';

const USER_ID = '507f1f77bcf86cd799439011';
const INVENTORY_ID = '507f1f77bcf86cd799439012';
const PLAYER_ID = '1000000001';

const names: Record<string, Record<number, string>> = {
  [AssetType.CHARACTER]: { 1: 'Salik', 4: 'Habeeb' },
  [AssetType.EMOTE]: { 5: 'Sand Storm' },
  [AssetType.CAR_MODEL]: { 5: 'Falcon GT', 8: 'Dune Runner' },
  [AssetType.CAR_SKIN]: { 9: 'Sand Storm Skin', 21: 'Royal Fire' },
  [AssetType.RIM]: { 3: 'Split Five' },
  [AssetType.PLAYER_TITLE]: { 2: 'Rookie' },
};

/** car skin assetId -> car assetId it belongs to */
const skinCompat = { 9: 5, 21: 8 };
const decalPlacement = (decalAssetId: number) => ({
  decalAssetId,
  location: 3,
  radius: 0.5,
  angle: 15,
});

const buildCatalogDoc = (type: AssetType, assetId: number) => ({
  assetType: type,
  assetId,
  assetName: { en: names[type]?.[assetId] ?? '' },
  rarity: AssetRarity.COMMON,
  ...(type === AssetType.CAR_SKIN && skinCompat[assetId]
    ? { metaData: { parentAssetId: skinCompat[assetId] } }
    : {}),
});

const mockFetchFullDocs = async (
  refs: { assetType: AssetType; assetId: number }[],
) => {
  const map = new Map<string, ReturnType<typeof buildCatalogDoc>>();
  for (const ref of refs) {
    map.set(
      `${ref.assetType}:${ref.assetId}`,
      buildCatalogDoc(ref.assetType, ref.assetId),
    );
  }
  return map;
};

const baseInventory = () => ({
  _id: INVENTORY_ID,
  userId: USER_ID,
  ownCharacters: [
    { assetId: 1, isNew: false },
    { assetId: 4, isNew: true },
  ],
  eqpCharacter: 1,
  ownPlayerEmotes: [{ assetId: 5, isNew: true }],
  eqpPlayerEmotes: { 1: null, 2: null, 3: null, 4: null, 5: null },
  ownTitles: [{ assetId: 2, isNew: false }],
  eqpTitle: null,
  ownCars: [
    { assetId: 5, isNew: false },
    { assetId: 8, isNew: false },
  ],
  eqpCar: 5,
  eqpGlobalSkin: 9,
  ownCarSkins: [
    { assetId: 9, isNew: false },
    { assetId: 21, isNew: true },
  ],
  ownRims: [{ assetId: 3, isNew: false }],
  ownUnderglows: [{ assetId: 1, isNew: false }],
  ownDecals: [],
});

const carConfig = (
  assetId: number,
  skinAssetId: number,
  overrides = {},
) => ({
  _id: `config-${assetId}`,
  // a pre-BF9 row: 0 = empty (reads as -1 while asset 0 is not owned)
  userId: USER_ID,
  carAssetId: assetId,
  skinAssetId,
  eqpDecals: [],
  eqpRims: 0,
  eqpExhaustFx: 0,
  eqpUnderglow: 0,
  eqpPlateNumber: 0,
  eqpDriftTail: 0,
  eqpEngineSound: 0,
  eqpHornSound: 0,
  eqpPlateDecoration: 0,
  defaultConfig: {
    eqpDecals: [],
    eqpRims: 0,
    eqpExhaustFx: 0,
    eqpUnderglow: 0,
    eqpPlateNumber: 0,
    eqpDriftTail: 0,
    eqpEngineSound: 0,
    eqpHornSound: 0,
    eqpPlateDecoration: 0,
  },
  ...overrides,
});


/** Owned rows without the M15 ownership record (source / date). */
const bare = (rows?: unknown[]) =>
  (rows ?? []).map((row) => {
    const { source: _s, acquiredAt: _a, ...rest } = row as Record<string, unknown>;
    return rest;
  });

describe('PlayerInventoryService', () => {
  let service: PlayerInventoryService;
  let repo: {
    findByUserId: jest.Mock;
    findByUserIds: jest.Mock;
    findById: jest.Mock;
    update: jest.Mock;
    create: jest.Mock;
    delete: jest.Mock;
    deleteByUserId: jest.Mock;
    pushOwnedIfAbsent: jest.Mock;
  };
  let redis: {
    get: jest.Mock;
    set: jest.Mock;
    del: jest.Mock;
    delPattern: jest.Mock;
    delLangKeys: jest.Mock;
  };
  let gameData: { getAllDefaultAsset: jest.Mock };
  let assetData: {
    fetchFullDocs: jest.Mock;
    fetchFullDocsByMongoIds: jest.Mock;
    getParentAssetId: jest.Mock;
    isCompatible: jest.Mock;
    findActiveByItemCodes: jest.Mock;
  };
  let carConfigService: {
    findByUserId: jest.Mock;
    create: jest.Mock;
    createKitConfigInSession: jest.Mock;
    refreshUserCache: jest.Mock;
    updateByCarAssetId: jest.Mock;
  };
  let carService: { findAll: jest.Mock };
  let userService: {
    findAll: jest.Mock;
    existsByPlayerId: jest.Mock;
    findById: jest.Mock;
  };
  let queueService: { addJob: jest.Mock };

  beforeEach(async () => {
    repo = {
      findByUserId: jest.fn().mockResolvedValue(baseInventory()),
      findByUserIds: jest.fn().mockResolvedValue([]),
      findById: jest.fn().mockResolvedValue(baseInventory()),
      update: jest.fn().mockResolvedValue(baseInventory()),
      create: jest.fn().mockResolvedValue(baseInventory()),
      delete: jest.fn().mockResolvedValue(baseInventory()),
      deleteByUserId: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      pushOwnedIfAbsent: jest.fn().mockResolvedValue(true),
    };

    redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
      delPattern: jest.fn().mockResolvedValue(undefined),
      delLangKeys: jest.fn().mockResolvedValue(undefined),
    };

    gameData = { getAllDefaultAsset: jest.fn().mockResolvedValue([]) };

    assetData = {
      fetchFullDocs: jest.fn().mockImplementation(mockFetchFullDocs),
      fetchFullDocsByMongoIds: jest.fn().mockResolvedValue(new Map()),
      findActiveByItemCodes: jest.fn().mockResolvedValue([]),
      getParentAssetId: jest
        .fn()
        .mockImplementation(
          async (assetType: AssetType, assetId: number) =>
            assetType === AssetType.CAR_SKIN
              ? skinCompat[assetId]
              : undefined,
        ),
      isCompatible: jest.fn().mockImplementation(
        async (assetType: AssetType, assetId: number, parentAssetId: number) =>
          assetType === AssetType.CAR_SKIN
            ? skinCompat[assetId] === parentAssetId
            : true,
      ),
    };

    carConfigService = {
      findByUserId: jest.fn().mockResolvedValue({
        data: [
          carConfig(5, 9, {
            eqpRims: 3,
            eqpDecals: [decalPlacement(1)],
          }),
          carConfig(8, 21),
        ],
      }),
      create: jest.fn().mockResolvedValue({}),
      createKitConfigInSession: jest.fn().mockResolvedValue(true),
      refreshUserCache: jest.fn().mockResolvedValue(undefined),
      updateByCarAssetId: jest.fn().mockResolvedValue({ status: true }),
    };

    carService = {
      findAll: jest.fn().mockResolvedValue({ data: [] }),
    };

    userService = {
      findAll: jest.fn().mockResolvedValue([]),
      existsByPlayerId: jest.fn().mockResolvedValue({ _id: USER_ID }),
      findById: jest.fn().mockResolvedValue({
        data: {
          id: PLAYER_ID,
          first_name: 'Ali',
          last_name: 'S',
          picture: null,
          avatar_id: 1,
          totalCoins: 10,
          totalTickets: 0,
          totalXp: 150,
          totalDriftScore: 0,
          rank_text: 'Bronze',
          rank_id: 1,
          level: 2,
          level_target: 200,
          currentBase_XP: 100,
          xpFillImage_Percentage: 0.5,
          tutorial_progress: 1,
          live_status: 1,
        },
      }),
    };
    queueService = { addJob: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlayerInventoryService,
        { provide: PlayerInventoryRepository, useValue: repo },
        { provide: RedisService, useValue: redis },
        { provide: GameDataService, useValue: gameData },
        { provide: CarConfigService, useValue: carConfigService },
        { provide: CarService, useValue: carService },
        { provide: UserService, useValue: userService },
        { provide: AssetDataService, useValue: assetData },
        {
          provide: GameSettingService,
          useValue: {
            getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
          },
        },
        { provide: QueueService, useValue: queueService },
        {
          provide: SocketService,
          useValue: {
            emitFriendProfileChanged: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: LocalizationService,
          useValue: {
            translateByI18: jest.fn(
              () => 'Inventory updated successfully',
            ),
          },
        },
      ],
    }).compile();

    service = module.get<PlayerInventoryService>(PlayerInventoryService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findByUserId', () => {
    it('returns every owned asset as { assetId, assetName, isNew }', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.owned_character).toEqual([
        {
          assetId: 1,
          assetUniqueId: `${AssetType.CHARACTER}1`,
          assetName: 'Salik',
          assetRarity: AssetRarity.COMMON,
          isNew: false,
        },
        {
          assetId: 4,
          assetUniqueId: `${AssetType.CHARACTER}4`,
          assetName: 'Habeeb',
          assetRarity: AssetRarity.COMMON,
          isNew: true,
        },
      ]);
      expect(data.equipped_character).toBe(1);
    });

    it('returns empty categories as [] and null', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.owned_companions).toEqual([]);
      expect(data.equipped_companion).toBeNull();
      expect(data.owned_hornSounds).toEqual([]);
    });

    it('returns player titles under owned_titles', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.owned_titles).toEqual([
        {
          assetId: 2,
          assetUniqueId: `${AssetType.PLAYER_TITLE}2`,
          assetName: 'Rookie',
          assetRarity: AssetRarity.COMMON,
          isNew: false,
        },
      ]);
      expect(data.equipped_title).toBeNull();
    });

    it('returns emote slots 1-5', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(Object.keys(data.equipped_playerEmotes as object)).toEqual([
        '1',
        '2',
        '3',
        '4',
        '5',
      ]);
    });

    it('returns equipped_globalSkin from inventory eqpGlobalSkin', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.equipped_car).toBe(5);
      expect(data.equipped_globalSkin).toBe(9);
      expect(data.owned_cars).toEqual(
        expect.arrayContaining([
          {
            assetId: 5,
            assetUniqueId: `${AssetType.CAR_MODEL}5`,
            assetName: 'Falcon GT',
            assetRarity: AssetRarity.COMMON,
            isNew: false,
          },
        ]),
      );
      expect(data.owned_cars).toHaveLength(2);
    });

    it('returns null equipped_globalSkin when inventory has none equipped', async () => {
      repo.findByUserId.mockResolvedValue({
        ...baseInventory(),
        eqpGlobalSkin: null,
      });

      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.equipped_globalSkin).toBeNull();
    });

    it('resolves the car each owned skin belongs to', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.owned_carSkins).toEqual([
        {
          assetId: 9,
          assetUniqueId: `${AssetType.CAR_SKIN}9`,
          assetName: 'Sand Storm Skin',
          assetRarity: AssetRarity.COMMON,
          isNew: false,
          carAssetId: 5,
          eqpRims: 3,
          eqpDecals: [decalPlacement(1)],
          eqpExhaustFx: -1,
          eqpUnderglow: -1,
          eqpPlateNumber: 0,
          eqpDriftTail: -1,
          eqpEngineSound: -1,
          eqpHornSound: -1,
          eqpPlateDecoration: -1,
          defaultConfig: {
            eqpRims: -1,
            eqpDecals: [],
            eqpExhaustFx: -1,
            eqpUnderglow: -1,
            eqpPlateNumber: 0,
            eqpDriftTail: -1,
            eqpEngineSound: -1,
            eqpHornSound: -1,
            eqpPlateDecoration: -1,
          },
        },
        {
          assetId: 21,
          assetUniqueId: `${AssetType.CAR_SKIN}21`,
          assetName: 'Royal Fire',
          assetRarity: AssetRarity.COMMON,
          isNew: true,
          carAssetId: 8,
          eqpRims: -1,
          eqpDecals: [],
          eqpExhaustFx: -1,
          eqpUnderglow: -1,
          eqpPlateNumber: 0,
          eqpDriftTail: -1,
          eqpEngineSound: -1,
          eqpHornSound: -1,
          eqpPlateDecoration: -1,
          defaultConfig: {
            eqpRims: -1,
            eqpDecals: [],
            eqpExhaustFx: -1,
            eqpUnderglow: -1,
            eqpPlateNumber: 0,
            eqpDriftTail: -1,
            eqpEngineSound: -1,
            eqpHornSound: -1,
            eqpPlateDecoration: -1,
          },
        },
      ]);
    });

    it('caches the payload per language', async () => {
      await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(redis.set).toHaveBeenCalledWith(
        `playerInventoryData:user:${USER_ID}:lang:${Language.ENGLISH}`,
        expect.objectContaining({ owned_character: expect.any(Array) }),
      );
    });

    it('serves a cached payload without reading mongo', async () => {
      redis.get.mockResolvedValue(JSON.stringify({ owned_character: [] }));

      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data).toEqual({ owned_character: [] });
      expect(repo.findByUserId).not.toHaveBeenCalled();
    });

    it('returns only requested fields from a cached full payload', async () => {
      redis.get.mockResolvedValue(
        JSON.stringify({
          equipped_character: 1,
          equipped_car: 5,
          owned_character: [{ assetId: 1 }],
        }),
      );

      const { data } = await service.findByUserId(
        USER_ID,
        Language.ENGLISH,
        'equipped_character,equipped_car',
      );

      expect(data).toEqual({
        equipped_character: 1,
        equipped_car: 5,
      });
      expect(repo.findByUserId).not.toHaveBeenCalled();
    });

    it('builds full payload on cache miss then returns a slice', async () => {
      redis.get.mockResolvedValue(null);

      const { data } = await service.findByUserId(
        USER_ID,
        Language.ENGLISH,
        'equipped_character,equipped_car',
      );

      expect(data).toEqual({
        equipped_character: 1,
        equipped_car: 5,
      });
      expect(redis.set).toHaveBeenCalledWith(
        `playerInventoryData:user:${USER_ID}:lang:${Language.ENGLISH}`,
        expect.objectContaining({
          equipped_character: 1,
          equipped_car: 5,
          owned_character: expect.any(Array),
        }),
      );
    });

    it('rejects unknown fields query tokens', async () => {
      await expect(
        service.findByUserId(USER_ID, Language.ENGLISH, 'not_a_field'),
      ).rejects.toThrow('Unknown inventory fields: not_a_field');
    });
  });

  describe('findOtherPlayerProfile', () => {
    const viewerId = '507f1f77bcf86cd799439099';

    it('merges user findById fields with equipped garage keys', async () => {
      const { data } = await service.findOtherPlayerProfile(
        viewerId,
        PLAYER_ID,
      );

      expect(userService.findById).toHaveBeenCalledWith(
        USER_ID,
        false,
        Language.ENGLISH,
      );
      expect(data.level).toBe(2);
      expect(data.level_target).toBe(200);
      expect(data.current_XP).toBe(150);
      expect(data.xpFillImage_Percentage).toBe(0.5);
      expect(data.equipped_character).toBe(1);
      expect(data.equipped_car).toBe(5);
      expect(data.equipped_globalSkin).toBe(9);
    });

    it('returns only the equipped global skin current config, not defaultConfig', async () => {
      const { data } = await service.findOtherPlayerProfile(
        viewerId,
        PLAYER_ID,
      );

      expect(data.car_config).toMatchObject({
        assetId: 9,
        assetUniqueId: `${AssetType.CAR_SKIN}9`,
        assetName: 'Sand Storm Skin',
        carAssetId: 5,
        eqpRims: 3,
        eqpDecals: [decalPlacement(1)],
      });
      expect(data.car_config).not.toHaveProperty('defaultConfig');
    });

    it('returns null car_config when no global skin is equipped', async () => {
      repo.findByUserId.mockResolvedValue({
        ...baseInventory(),
        eqpGlobalSkin: null,
      });

      const { data } = await service.findOtherPlayerProfile(
        viewerId,
        PLAYER_ID,
      );

      expect(data.equipped_globalSkin).toBeNull();
      expect(data.car_config).toBeNull();
    });

    it('rejects an invalid player id', async () => {
      await expect(
        service.findOtherPlayerProfile(viewerId, 'bad-id'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('throws when the player does not exist', async () => {
      userService.existsByPlayerId.mockResolvedValue(null);

      await expect(
        service.findOtherPlayerProfile(viewerId, PLAYER_ID),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('updateByUserId', () => {
    it('equips an owned asset and clears isNew when it was new', async () => {
      await service.updateByUserId(USER_ID, { equipped_character: 4 });

      expect(repo.update).toHaveBeenCalledWith(INVENTORY_ID, {
        eqpCharacter: 4,
        ownCharacters: [
          { assetId: 1, isNew: false },
          { assetId: 4, isNew: false },
        ],
      });
    });

    it('equips without rewriting the own list when isNew is already false', async () => {
      await service.updateByUserId(USER_ID, { equipped_character: 1 });

      expect(repo.update).toHaveBeenCalledWith(INVENTORY_ID, {
        eqpCharacter: 1,
      });
    });

    it('rejects an asset the player does not own', async () => {
      await expect(
        service.updateByUserId(USER_ID, { equipped_character: 77 }),
      ).rejects.toThrow(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('equips an emote into slot 5 and clears isNew', async () => {
      await service.updateByUserId(USER_ID, {
        equipped_playerEmotes: { 5: 5 },
      });

      expect(repo.update).toHaveBeenCalledWith(INVENTORY_ID, {
        'eqpPlayerEmotes.1': null,
        'eqpPlayerEmotes.2': null,
        'eqpPlayerEmotes.3': null,
        'eqpPlayerEmotes.4': null,
        'eqpPlayerEmotes.5': 5,
        ownPlayerEmotes: [{ assetId: 5, isNew: false }],
      });
    });

    it('rejects an emote slot outside 1-5', async () => {
      await expect(
        service.updateByUserId(USER_ID, {
          equipped_playerEmotes: { 9: 5 } as never,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects an emote the player does not own', async () => {
      await expect(
        service.updateByUserId(USER_ID, { equipped_playerEmotes: { 1: 404 } }),
      ).rejects.toThrow(BadRequestException);
    });

    it('invalidates the garage payload after an equip', async () => {
      await service.updateByUserId(USER_ID, { equipped_character: 4 });

      expect(redis.delLangKeys).toHaveBeenCalledWith(
        `playerInventoryData:user:${USER_ID}`,
      );
    });

    it('rejects car_configs that omit eqpCarSkins', async () => {
      await expect(
        service.updateByUserId(USER_ID, {
          car_configs: [{ eqpRims: 3 }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });

    it('ignores carAssetId and patches the theme identified by eqpCarSkins', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [{ carAssetId: 8, eqpCarSkins: 9, eqpRims: 3 }],
      });

      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpCarSkins: 9, eqpRims: 3 },
      );
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('ignores equipped_car', async () => {
      await service.updateByUserId(USER_ID, { equipped_car: 8 });

      expect(repo.update).not.toHaveBeenCalled();
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });

    it('sets eqpCar and eqpGlobalSkin from equipped_globalSkin parent car', async () => {
      await service.updateByUserId(USER_ID, { equipped_globalSkin: 9 });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({ eqpCar: 5, eqpGlobalSkin: 9 }),
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpCarSkins: 9 },
      );
    });

    it('ignores equipped_car when equipped_globalSkin is also sent', async () => {
      await service.updateByUserId(USER_ID, {
        equipped_car: 8,
        equipped_globalSkin: 9,
      });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({ eqpCar: 5, eqpGlobalSkin: 9 }),
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpCarSkins: 9 },
      );
    });

    it('clears isNew when equipped_globalSkin equips a new skin', async () => {
      await service.updateByUserId(USER_ID, { equipped_globalSkin: 21 });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({
          eqpCar: 8,
          eqpGlobalSkin: 21,
          ownCarSkins: [
            { assetId: 9, isNew: false },
            { assetId: 21, isNew: false },
          ],
        }),
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        8,
        { eqpCarSkins: 21 },
      );
    });

    it('does not change inventory active car/skin from car_configs eqpCarSkins', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [{ eqpCarSkins: 21, eqpRims: 3 }],
      });

      expect(repo.update).not.toHaveBeenCalled();
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        8,
        { eqpCarSkins: 21, eqpRims: 3 },
      );
    });

    it('rejects equipped_globalSkin the player does not own', async () => {
      await expect(
        service.updateByUserId(USER_ID, { equipped_globalSkin: 404 }),
      ).rejects.toThrow(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });

    it('rejects equipped_globalSkin whose parent car is not owned', async () => {
      assetData.getParentAssetId.mockImplementation(
        async (assetType: AssetType, assetId: number) =>
          assetType === AssetType.CAR_SKIN
            ? assetId === 9
              ? 99
              : skinCompat[assetId]
            : undefined,
      );

      await expect(
        service.updateByUserId(USER_ID, { equipped_globalSkin: 9 }),
      ).rejects.toThrow(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('updates a car theme identified only by eqpCarSkins', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [{ eqpCarSkins: 9, eqpRims: 3 }],
      });

      expect(repo.update).not.toHaveBeenCalled();
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpCarSkins: 9, eqpRims: 3 },
      );
    });

    it('updates multiple car configs in one request', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [
          { eqpCarSkins: 9, eqpRims: 3 },
          { eqpCarSkins: 21, eqpUnderglow: 1 },
        ],
      });

      expect(carConfigService.updateByCarAssetId).toHaveBeenNthCalledWith(
        1,
        USER_ID,
        5,
        { eqpCarSkins: 9, eqpRims: 3 },
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenNthCalledWith(
        2,
        USER_ID,
        8,
        { eqpCarSkins: 21, eqpUnderglow: 1 },
      );
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('rejects car_configs that target a skin the player does not own', async () => {
      await expect(
        service.updateByUserId(USER_ID, {
          car_configs: [{ eqpCarSkins: 99, eqpRims: 3 }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });

    it('does not write inventory when car-config loadout validation fails', async () => {
      await expect(
        service.updateByUserId(USER_ID, {
          equipped_globalSkin: 9,
          car_configs: [{ eqpCarSkins: 9, eqpRims: 999 }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });
  });

  describe('photo packs (BF70 · TC-304)', () => {
    const withPhotos = (ids: number[]) => {
      const inv = {
        ...baseInventory(),
        ownAvatars: ids.map((assetId) => ({ assetId, isNew: false })),
      };
      repo.findByUserId.mockResolvedValue(inv);
      repo.findById.mockResolvedValue(inv);
    };

    it('the Garage list shows the photos of an owned pack, not the pack', async () => {
      withPhotos([901, 1001, 0, 1, 2, 3, 4, 5, 1006]);
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);
      expect(
        (data.owned_avatars as { assetId: number }[]).map((a) => a.assetId),
      ).toEqual([901, 0, 1, 2, 3, 4, 5, 1006]);
    });

    it('EQUIP on a pack puts on its first photo', async () => {
      withPhotos([901, 1001, 0, 1, 2, 3, 4, 5]);
      await service.updateByUserId(USER_ID, { equipped_avatar: 1001 });
      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({ eqpAvatar: 0 }),
      );
    });

    it('a pack that is not owned cannot be equipped', async () => {
      withPhotos([901]);
      await expect(
        service.updateByUserId(USER_ID, { equipped_avatar: 1001 }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('createDefaultInvPayload (BF9 §39: starter list only)', () => {
    const starterRows = [
      {
        assetType: AssetType.CAR_SKIN,
        assetId: 0,
        metaData: { itemCode: 'CAR-001', parentAssetId: 0 },
      },
      { assetType: AssetType.CHARACTER, assetId: 0, metaData: { itemCode: 'CHR-001' } },
      { assetType: AssetType.NAME_FRAME, assetId: 10, metaData: { itemCode: 'NFR-S01' } },
      { assetType: AssetType.PLAYER_TITLE, assetId: 46, metaData: { itemCode: 'TTL-S01' } },
    ];

    beforeEach(() => {
      assetData.findActiveByItemCodes.mockResolvedValue(starterRows);
      // A live-ops default set full of paid items: never granted.
      gameData.getAllDefaultAsset.mockResolvedValue([
        { assetRefId: { assetType: AssetType.RIM, assetId: 0, assetName: { en: 'x' } } },
        {
          assetRefId: {
            assetType: AssetType.NEON_UNDERGLOW,
            assetId: 0,
            assetName: { en: 'x' },
          },
        },
      ]);
    });

    it('owns the starter list + CAR-001 Common kit only, never the live-ops default set', async () => {
      const payload = await service.createDefaultInvPayload(false);

      expect(gameData.getAllDefaultAsset).not.toHaveBeenCalled();
      expect(assetData.findActiveByItemCodes).toHaveBeenCalledWith(
        expect.arrayContaining(['CAR-001', 'CHR-001', 'NFR-S01', 'TTL-S01']),
      );
      expect(bare(payload.ownCharacters)).toEqual([{ assetId: 0, isNew: false }]);
      expect(bare(payload.ownCarSkins)).toEqual([{ assetId: 0, isNew: false }]);
      expect(bare(payload.ownCars)).toEqual([{ assetId: 0, isNew: false }]);
      expect(bare(payload.ownNameFrames)).toEqual([{ assetId: 10, isNew: false }]);
      expect(bare(payload.ownTitles)).toEqual([{ assetId: 46, isNew: false }]);
      // CAR-001-K1 Stallion Standard Rims (5011), CAR-001-K2 Underglow (5012).
      expect(payload.ownRims).toEqual([{ assetId: 5011, isNew: false, source: 'kit' }]);
      expect(payload.ownUnderglows).toEqual([
        { assetId: 5012, isNew: false, source: 'kit' },
      ]);
      expect(payload.ownPlateNumbers).toEqual([defaultPlateAsset()]);
      for (const own of [
        'ownAvatars',
        'ownAvatarFrames',
        'ownPlayerEmotes',
        'ownVictorySprays',
        'ownCompanions',
        'ownDecals',
        'ownExhaustFx',
        'ownEngineSounds',
        'ownHornSounds',
      ] as const) {
        expect(payload[own]).toEqual([]);
      }
      expect(payload.eqpCharacter).toBe(0);
      expect(payload.eqpNameFrame).toBe(10);
      expect(payload.eqpTitle).toBe(46);
      expect(payload.eqpGlobalSkin).toBe(0);
      expect(payload.eqpCar).toBe(0);
      expect(payload.eqpAvatar).toBeUndefined();
      expect(payload.eqpPlayerEmotes).toBeUndefined();
    });

    it('caches the starter template under its own key and serves it from cache', async () => {
      await service.createDefaultInvPayload(false);
      expect(redis.set).toHaveBeenCalledWith(
        'playerInventoryData:starterInventory',
        expect.any(Object),
      );

      redis.get.mockResolvedValue(
        JSON.stringify({ ownCharacters: [{ assetId: 9, isNew: false }] }),
      );
      const cached = await service.createDefaultInvPayload(true);
      expect(redis.get).toHaveBeenCalledWith('playerInventoryData:starterInventory');
      expect(bare(cached.ownCharacters)).toEqual([{ assetId: 9, isNew: false }]);
    });

    it('creates every owned list empty (plate 4235 only) when no starter row is in the catalog', async () => {
      assetData.findActiveByItemCodes.mockResolvedValue([]);

      const payload = await service.createDefaultInvPayload(false);

      expect(payload.ownCharacters).toEqual([]);
      expect(payload.ownRims).toEqual([]);
      expect(payload.ownUnderglows).toEqual([]);
      // The shared default plate 4235 is always granted.
      expect(payload.ownPlateNumbers).toEqual([defaultPlateAsset()]);
      expect(payload.eqpCharacter).toBeUndefined();
    });
  });

  describe('liveOpsDefaultPayload (QA grant all only, BF9 §39)', () => {
    const liveOps = () =>
      (
        service as unknown as {
          liveOpsDefaultPayload(): Promise<UpdatePlayerInventoryDto>;
        }
      ).liveOpsDefaultPayload();

    const defaultAsset = (assetType: AssetType, assetId: number) => ({
      assetRefId: { assetType, assetId, assetName: { en: 'x' } },
    });

    beforeEach(() => {
      gameData.getAllDefaultAsset.mockResolvedValue([
        defaultAsset(AssetType.CHARACTER, 4),
        defaultAsset(AssetType.CHARACTER, 1),
        defaultAsset(AssetType.PLAYER_TITLE, 2),
        defaultAsset(AssetType.EMOTE, 3),
        defaultAsset(AssetType.EMOTE, 1),
        defaultAsset(AssetType.EMOTE, 5),
        defaultAsset(AssetType.EMOTE, 2),
        defaultAsset(AssetType.EMOTE, 4),
        defaultAsset(AssetType.POST_MATCH_STAMP, 1),
        defaultAsset(AssetType.COMPANION, 1),
        defaultAsset(AssetType.CAR_MODEL, 5),
        defaultAsset(AssetType.PHOTO, 1),
        defaultAsset(AssetType.PHOTO_FRAME, 1),
        defaultAsset(AssetType.NAME_FRAME, 1),
        defaultAsset(AssetType.HORN_SOUND, 1),
        defaultAsset(AssetType.CURRENCY, 0),
      ]);
    });

    it('routes each default asset to its owned array, sorted by assetId', async () => {
      const payload = await liveOps();

      expect(bare(payload.ownCharacters)).toEqual([
        { assetId: 1, isNew: false },
        { assetId: 4, isNew: false },
      ]);
      expect(bare(payload.ownTitles)).toEqual([{ assetId: 2, isNew: false }]);
      expect(bare(payload.ownHornSounds)).toEqual([{ assetId: 1, isNew: false }]);
    });

    it('ignores asset types that are not inventory categories', async () => {
      const payload = await liveOps();

      expect(Object.values(payload).flat()).not.toContainEqual(
        expect.objectContaining({ assetType: AssetType.CURRENCY }),
      );
    });

    it('equips all default global slots that support defaultEquip', async () => {
      const payload = await liveOps();

      expect(payload.eqpCharacter).toBe(1);
      expect(payload.eqpAvatar).toBe(1);
      expect(payload.eqpAvatarFrame).toBe(1);
      expect(payload.eqpNameFrame).toBe(1);
      expect(payload.eqpVictorySpray).toBe(1);
      expect(payload.eqpCompanion).toBe(1);
      expect(payload.eqpCar).toBe(5);
      expect(payload.eqpTitle).toBe(2);
    });

    it('fills all five emote slots from the five default emotes', async () => {
      const payload = await liveOps();

      expect(bare(payload.ownPlayerEmotes)).toEqual([
        { assetId: 1, isNew: false },
        { assetId: 2, isNew: false },
        { assetId: 3, isNew: false },
        { assetId: 4, isNew: false },
        { assetId: 5, isNew: false },
      ]);
      expect(payload.eqpPlayerEmotes).toEqual({
        1: 1,
        2: 2,
        3: 3,
        4: 4,
        5: 5,
      });
    });

    it('creates every owned array even when there are no defaults', async () => {
      gameData.getAllDefaultAsset.mockResolvedValue([]);

      const payload = await liveOps();

      expect(bare(payload.ownCharacters)).toEqual([]);
      expect(bare(payload.ownVictorySprays)).toEqual([]);
      // The plate 4235 comes with the starter list, not the live-ops set.
      expect(payload.ownPlateNumbers).toEqual([]);
      expect(payload.eqpCharacter).toBeUndefined();
      expect(payload.eqpPlayerEmotes).toBeUndefined();
    });

    it('loads default assets with comboItems included', async () => {
      await liveOps();

      expect(gameData.getAllDefaultAsset).toHaveBeenCalledWith(undefined, true);
    });

    it('expands combo children into own* by assetType and never owns the combo parent', async () => {
      const charRef = 'aaaaaaaaaaaaaaaaaaaaaaaa';
      const rimRef = 'bbbbbbbbbbbbbbbbbbbbbbbb';
      const currencyRef = 'cccccccccccccccccccccccc';
      const nestedComboRef = 'dddddddddddddddddddddddd';

      gameData.getAllDefaultAsset.mockResolvedValue([
        defaultAsset(AssetType.CHARACTER, 1),
        {
          assetRefId: {
            assetType: AssetType.COMBO,
            assetId: 99,
            assetName: { en: 'starter pack' },
          },
          comboItems: [
            { assetRefId: charRef, quantity: 3 },
            { assetRefId: rimRef, quantity: 1 },
            { assetRefId: currencyRef, quantity: 100 },
            { assetRefId: nestedComboRef, quantity: 1 },
          ],
        },
        {
          assetRefId: {
            assetType: AssetType.COMBO,
            assetId: 100,
            assetName: { en: 'duplicate pack' },
          },
          comboItems: [{ assetRefId: rimRef, quantity: 2 }],
        },
      ]);

      assetData.fetchFullDocsByMongoIds.mockResolvedValue(
        new Map([
          [
            charRef,
            {
              assetType: AssetType.CHARACTER,
              assetId: 1,
              assetName: { en: 'Salik' },
            },
          ],
          [
            rimRef,
            {
              assetType: AssetType.RIM,
              assetId: 3,
              assetName: { en: 'Split Five' },
            },
          ],
          [
            currencyRef,
            {
              assetType: AssetType.CURRENCY,
              assetId: 0,
              assetName: { en: 'Coin' },
            },
          ],
          [
            nestedComboRef,
            {
              assetType: AssetType.COMBO,
              assetId: 50,
              assetName: { en: 'nested' },
            },
          ],
        ]),
      );

      const payload = await liveOps();

      expect(bare(payload.ownCharacters)).toEqual([{ assetId: 1, isNew: false }]);
      expect(bare(payload.ownRims)).toEqual([{ assetId: 3, isNew: false }]);
      expect(payload.ownCharacters).not.toContainEqual(
        expect.objectContaining({ assetId: 99 }),
      );
      expect(Object.values(payload).flat()).not.toContainEqual(
        expect.objectContaining({ assetId: 50 }),
      );
      expect(assetData.fetchFullDocsByMongoIds).toHaveBeenCalledWith([
        charRef,
        rimRef,
        currencyRef,
        nestedComboRef,
        rimRef,
      ]);
    });

    it('adds linked car_model once when combo grants car_skins', async () => {
      const skinARef = 'eeeeeeeeeeeeeeeeeeeeeeee';
      const skinBRef = 'ffffffffffffffffffffffff';
      const skinOtherCarRef = '111111111111111111111111';

      gameData.getAllDefaultAsset.mockResolvedValue([
        {
          assetRefId: {
            assetType: AssetType.COMBO,
            assetId: 10,
            assetName: { en: 'car pack' },
          },
          comboItems: [
            { assetRefId: skinARef, quantity: 1 },
            { assetRefId: skinBRef, quantity: 1 },
            { assetRefId: skinOtherCarRef, quantity: 1 },
          ],
        },
      ]);

      assetData.fetchFullDocsByMongoIds.mockResolvedValue(
        new Map([
          [
            skinARef,
            {
              assetType: AssetType.CAR_SKIN,
              assetId: 9,
              assetName: { en: 'Sand Storm Skin' },
              metaData: { parentAssetId: 5 },
            },
          ],
          [
            skinBRef,
            {
              assetType: AssetType.CAR_SKIN,
              assetId: 10,
              assetName: { en: 'Same car other skin' },
              metaData: { parentAssetId: 5 },
            },
          ],
          [
            skinOtherCarRef,
            {
              assetType: AssetType.CAR_SKIN,
              assetId: 21,
              assetName: { en: 'Royal Fire' },
              metaData: { parentAssetId: 14 },
            },
          ],
        ]),
      );

      const payload = await liveOps();

      expect(bare(payload.ownCarSkins)).toEqual([
        { assetId: 9, isNew: false },
        { assetId: 10, isNew: false },
        { assetId: 21, isNew: false },
      ]);
      expect(bare(payload.ownCars)).toEqual([
        { assetId: 5, isNew: false },
        { assetId: 14, isNew: false },
      ]);
      expect(payload.eqpCar).toBe(5);
      expect(payload.eqpGlobalSkin).toBe(9);
    });

    it('equips the first sorted ownCarSkins entry and its parent car', async () => {
      const skinHighRef = '222222222222222222222222';
      const skinLowRef = '333333333333333333333333';

      gameData.getAllDefaultAsset.mockResolvedValue([
        {
          assetRefId: {
            assetType: AssetType.COMBO,
            assetId: 10,
            assetName: { en: 'car pack' },
          },
          comboItems: [
            { assetRefId: skinHighRef, quantity: 1 },
            { assetRefId: skinLowRef, quantity: 1 },
          ],
        },
      ]);

      assetData.fetchFullDocsByMongoIds.mockResolvedValue(
        new Map([
          [
            skinHighRef,
            {
              assetType: AssetType.CAR_SKIN,
              assetId: 21,
              assetName: { en: 'Royal Fire' },
              metaData: { parentAssetId: 14 },
            },
          ],
          [
            skinLowRef,
            {
              assetType: AssetType.CAR_SKIN,
              assetId: 9,
              assetName: { en: 'Sand Storm Skin' },
              metaData: { parentAssetId: 5 },
            },
          ],
        ]),
      );

      const payload = await liveOps();

      expect(payload.ownCarSkins?.map((skin) => skin.assetId)).toEqual([9, 21]);
      expect(payload.eqpGlobalSkin).toBe(9);
      expect(payload.eqpCar).toBe(5);
    });

    it('leaves eqpGlobalSkin unset when no default skins are granted', async () => {
      const payload = await liveOps();

      expect(bare(payload.ownCarSkins)).toEqual([]);
      expect(payload.eqpGlobalSkin).toBeUndefined();
      expect(payload.eqpCar).toBe(5);
    });
  });

  describe('findById', () => {
    it('returns a cached inventory document', async () => {
      redis.get.mockResolvedValue(JSON.stringify(baseInventory()));

      const doc = await service.findById(INVENTORY_ID);

      expect(doc._id).toBe(INVENTORY_ID);
      expect(repo.findById).not.toHaveBeenCalled();
    });

    it('loads from mongo and writes through redis', async () => {
      const doc = await service.findById(INVENTORY_ID);

      expect(repo.findById).toHaveBeenCalledWith(INVENTORY_ID, undefined);
      expect(redis.set).toHaveBeenCalledWith(
        `playerInventoryData:${INVENTORY_ID}`,
        expect.objectContaining({ _id: INVENTORY_ID }),
      );
      expect(doc.eqpCar).toBe(5);
    });
  });

  describe('findByUserIdMongoDoc', () => {
    it('returns a cached mongo inventory doc', async () => {
      redis.get.mockResolvedValue(JSON.stringify(baseInventory()));

      const doc = await service.findByUserIdMongoDoc(USER_ID);

      expect(doc.userId).toBe(USER_ID);
      expect(repo.findByUserId).not.toHaveBeenCalled();
    });

    it('loads by userId and caches the mongo doc', async () => {
      const doc = await service.findByUserIdMongoDoc(USER_ID);

      expect(repo.findByUserId).toHaveBeenCalledWith(USER_ID, undefined);
      expect(redis.set).toHaveBeenCalledWith(
        `playerInventoryData:user:mongo:${USER_ID}`,
        expect.objectContaining({ userId: USER_ID }),
      );
      expect(doc._id).toBe(INVENTORY_ID);
    });
  });

  describe('findEquippedByUserIds', () => {
    it('returns an empty map for an empty user list', async () => {
      const result = await service.findEquippedByUserIds([]);

      expect(result.size).toBe(0);
      expect(repo.findByUserIds).not.toHaveBeenCalled();
    });

    it('localizes equipped titles for each user', async () => {
      repo.findByUserIds.mockResolvedValue([
        {
          userId: USER_ID,
          eqpAvatarFrame: 1,
          eqpNameFrame: 2,
          eqpTitle: 2,
        },
      ]);

      const result = await service.findEquippedByUserIds([USER_ID]);

      expect(result.get(USER_ID)).toEqual({
        eqpAvatar: 0,
        eqpAvatarFrame: 1,
        eqpNameFrame: 2,
        eqpTitle: { assetId: 2, assetName: 'Rookie' },
      });
    });
  });

  describe('updateById', () => {
    it('updates inventory and write-through caches', async () => {
      const updated = await service.updateById(INVENTORY_ID, {
        eqpCharacter: 4,
      });

      expect(repo.update).toHaveBeenCalledWith(INVENTORY_ID, {
        eqpCharacter: 4,
      });
      expect(redis.set).toHaveBeenCalledWith(
        `playerInventoryData:${INVENTORY_ID}`,
        expect.anything(),
      );
      expect(updated._id).toBe(INVENTORY_ID);
    });

    it('rejects reassigning userId when another inventory already exists', async () => {
      const otherUser = '507f1f77bcf86cd799439099';
      repo.findByUserId.mockResolvedValue({
        ...baseInventory(),
        _id: '507f1f77bcf86cd799439088',
        userId: otherUser,
      });

      await expect(
        service.updateById(INVENTORY_ID, { userId: otherUser }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('deleteByUserId', () => {
    it('deletes inventory and clears caches', async () => {
      const res = await service.deleteByUserId(USER_ID);

      expect(repo.deleteByUserId).toHaveBeenCalledWith(USER_ID);
      expect(redis.del).toHaveBeenCalled();
      expect(redis.delLangKeys).toHaveBeenCalledWith(
        `playerInventoryData:user:${USER_ID}`,
      );
      expect(res).toEqual({ status: true });
    });

    it('still succeeds when inventory is already missing', async () => {
      repo.findByUserId.mockRejectedValue(new NotFoundException());

      const res = await service.deleteByUserId(USER_ID);

      expect(repo.deleteByUserId).toHaveBeenCalledWith(USER_ID);
      expect(res).toEqual({ status: true });
    });
  });

  describe('create', () => {
    const starterRows = [
      {
        assetType: AssetType.CAR_SKIN,
        assetId: 0,
        metaData: { itemCode: 'CAR-001', parentAssetId: 0 },
      },
      { assetType: AssetType.CHARACTER, assetId: 0, metaData: { itemCode: 'CHR-001' } },
    ];

    it('creates the starter inventory, the CAR-001 config with its kit installed, and the audit job (BF9 §39)', async () => {
      repo.findByUserId.mockRejectedValue(new NotFoundException());
      assetData.findActiveByItemCodes.mockResolvedValue(starterRows);
      gameData.getAllDefaultAsset.mockResolvedValue([
        { assetRefId: { assetType: AssetType.RIM, assetId: 0, assetName: { en: 'x' } } },
      ]);

      const created = await service.create(USER_ID);

      expect(gameData.getAllDefaultAsset).not.toHaveBeenCalled();
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: USER_ID,
          ownCars: [expect.objectContaining({ assetId: 0, isNew: false })],
          ownRims: [expect.objectContaining({ assetId: 5011, source: 'kit' })],
          ownUnderglows: [expect.objectContaining({ assetId: 5012, source: 'kit' })],
        }),
      );
      // Kit path keeps the kit underglow (plain create() would null it).
      expect(carConfigService.create).not.toHaveBeenCalled();
      expect(carConfigService.createKitConfigInSession).toHaveBeenCalledWith(
        USER_ID,
        0,
        0,
        {
          eqpDecals: [],
          eqpRims: 5011,
          eqpExhaustFx: null,
          eqpUnderglow: 5012,
          eqpPlateNumber: null,
          eqpDriftTail: null,
          eqpEngineSound: null,
          eqpHornSound: null,
          eqpPlateDecoration: null,
        },
        null,
      );
      expect(carConfigService.refreshUserCache).toHaveBeenCalledWith(USER_ID);
      expect(queueService.addJob).toHaveBeenCalled();
      expect(created._id).toBe(INVENTORY_ID);
    });

    it('rejects when the user already has inventory', async () => {
      await expect(service.create(USER_ID)).rejects.toThrow(
        BadRequestException,
      );
      expect(repo.create).not.toHaveBeenCalled();
    });
  });

  describe('grantLiveOpsDefaultSet (QA grant all, BF9 §39)', () => {
    it('adds every live-ops default item the account lacks with source qa, and the combo car rows', async () => {
      const skinRef = 'aaaaaaaaaaaaaaaaaaaaaaaa';
      const rimRef = 'bbbbbbbbbbbbbbbbbbbbbbbb';
      const underglowRef = 'cccccccccccccccccccccccc';
      gameData.getAllDefaultAsset.mockResolvedValue([
        {
          assetRefId: { assetType: AssetType.CAR_MODEL, assetId: 5, assetName: { en: 'x' } },
        },
        {
          assetRefId: {
            assetType: AssetType.COMBO,
            assetId: 50,
            assetName: { en: 'starter theme' },
          },
          comboItems: [
            { assetRefId: skinRef, quantity: 1 },
            { assetRefId: rimRef, quantity: 1 },
            { assetRefId: underglowRef, quantity: 1 },
          ],
        },
      ]);
      assetData.fetchFullDocsByMongoIds.mockResolvedValue(
        new Map([
          [
            skinRef,
            { assetType: AssetType.CAR_SKIN, assetId: 9, metaData: { parentAssetId: 5 } },
          ],
          [rimRef, { assetType: AssetType.RIM, assetId: 3 }],
          [underglowRef, { assetType: AssetType.NEON_UNDERGLOW, assetId: 1401 }],
        ]),
      );
      // The rim is already owned (bought): left alone.
      repo.pushOwnedIfAbsent.mockImplementation(
        async (_u: string, field: string) => field !== 'ownRims',
      );
      const at = new Date('2026-11-23T00:00:00Z');

      const result = await service.grantLiveOpsDefaultSet(USER_ID, at);

      expect(repo.pushOwnedIfAbsent).toHaveBeenCalledWith(
        USER_ID,
        'ownUnderglows',
        { assetId: 1401, isNew: true, source: 'qa', acquiredAt: at },
        null,
      );
      expect(result.added).toEqual({ ownCars: 1, ownCarSkins: 1, ownUnderglows: 1 });
      expect(carConfigService.createKitConfigInSession).toHaveBeenCalledWith(
        USER_ID,
        5,
        9,
        expect.objectContaining({ eqpRims: 3, eqpUnderglow: null }),
        null,
      );
      expect(result.cars).toBe(1);
      expect(carConfigService.refreshUserCache).toHaveBeenCalledWith(USER_ID);
    });
  });

  describe('seed', () => {
    it('creates inventory for each user', async () => {
      userService.findAll.mockResolvedValue([{ _id: USER_ID }]);
      repo.findByUserId.mockRejectedValue(new NotFoundException());
      gameData.getAllDefaultAsset.mockResolvedValue([]);

      const res = await service.seed();

      expect(repo.create).toHaveBeenCalled();
      expect(res).toEqual({ ok: true });
    });

    it('returns ok when there are no users', async () => {
      userService.findAll.mockResolvedValue(null);

      await expect(service.seed()).resolves.toEqual({ ok: true });
    });
  });

  describe('seedEquippedItems', () => {
    it('patches equipped slots for each user', async () => {
      userService.findAll.mockResolvedValue([{ _id: USER_ID }]);
      const spy = jest
        .spyOn(service, 'updateByUserId')
        .mockResolvedValue({ message: 'Inventory updated successfully' });

      const res = await service.seedEquippedItems();

      expect(spy).toHaveBeenCalledWith(USER_ID, expect.any(Object));
      expect(res).toEqual({ ok: true });
      spy.mockRestore();
    });

    it('no-ops when there are no users', async () => {
      userService.findAll.mockResolvedValue(null);

      await expect(service.seedEquippedItems()).resolves.toBeUndefined();
    });
  });
});
