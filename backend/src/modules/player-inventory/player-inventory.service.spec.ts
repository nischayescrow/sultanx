import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PlayerInventoryService } from './player-inventory.service';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { UserService } from '../user/user.service';
import { AssetDataService } from '../assetData/assetData.service';
import { GameDataService } from '../gameData/gameData.service';
import { RedisService } from '../redis/redis.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { CarConfigService } from '../car-config/car-config.service';
import { QueueService } from '../queue/queue.service';
import { SocketService } from '../socket/socket.service';
import { AssetType, AssetRarity } from '../assetData/schemas/assetData.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';

const USER_ID = '507f1f77bcf86cd799439011';
const INVENTORY_ID = '507f1f77bcf86cd799439012';

const names: Record<string, Record<number, string>> = {
  [AssetType.CHARACTER]: { 1: 'Salik', 4: 'Habeeb' },
  [AssetType.EMOTE]: { 5: 'Sand Storm' },
  [AssetType.CAR_MODEL]: { 5: 'Falcon GT', 8: 'Dune Runner' },
  [AssetType.CAR_SKIN]: { 9: 'Sand Storm Skin', 21: 'Royal Fire' },
  [AssetType.RIM]: { 3: 'Split Five' },
  [AssetType.PLAYER_TITLE]: { 2: 'Rookie' },
};

/** car skin assetId -> car assetId it belongs to */
const skinCompat = { 9: 5, 21: 14 };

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
  ownDecals: [],
});

const carConfig = (assetId: number, overrides = {}) => ({
  _id: `config-${assetId}`,
  userId: USER_ID,
  assetId,
  eqpDecals: [],
  eqpRims: 0,
  eqpCarSkins: 0,
  eqpExhaustFx: 0,
  eqpUnderglow: 0,
  eqpPlateNumber: 0,
  eqpDriftTail: 0,
  eqpEngineSound: 0,
  eqpHornSound: 0,
  ...overrides,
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
  };
  let redis: {
    get: jest.Mock;
    set: jest.Mock;
    del: jest.Mock;
    delPattern: jest.Mock;
  };
  let gameData: { getAllDefaultAsset: jest.Mock };
  let assetData: {
    fetchFullDocs: jest.Mock;
    fetchFullDocsByMongoIds: jest.Mock;
    getParentAssetId: jest.Mock;
    getDefaultSkinAssetId: jest.Mock;
  };
  let carConfigService: {
    findByUserId: jest.Mock;
    create: jest.Mock;
    updateByCarAssetId: jest.Mock;
  };
  let userService: { findAll: jest.Mock };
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
    };

    redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
      delPattern: jest.fn().mockResolvedValue(undefined),
    };

    gameData = { getAllDefaultAsset: jest.fn().mockResolvedValue([]) };

    assetData = {
      fetchFullDocs: jest.fn().mockImplementation(mockFetchFullDocs),
      fetchFullDocsByMongoIds: jest.fn().mockResolvedValue(new Map()),
      getParentAssetId: jest
        .fn()
        .mockImplementation(
          async (assetType: AssetType, assetId: number) =>
            assetType === AssetType.CAR_SKIN
              ? skinCompat[assetId]
              : undefined,
        ),
      getDefaultSkinAssetId: jest.fn().mockResolvedValue(9),
    };

    carConfigService = {
      findByUserId: jest.fn().mockResolvedValue({
        data: [
          carConfig(5, { eqpRims: 3, eqpCarSkins: 9, eqpDecals: [1] }),
          carConfig(8),
        ],
      }),
      create: jest.fn().mockResolvedValue({}),
      updateByCarAssetId: jest.fn().mockResolvedValue({ status: true }),
    };

    userService = { findAll: jest.fn().mockResolvedValue([]) };
    queueService = { addJob: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlayerInventoryService,
        { provide: PlayerInventoryRepository, useValue: repo },
        { provide: RedisService, useValue: redis },
        { provide: GameDataService, useValue: gameData },
        { provide: CarConfigService, useValue: carConfigService },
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
          expect.objectContaining({
            assetId: 5,
            assetUniqueId: `${AssetType.CAR_MODEL}5`,
            assetName: 'Falcon GT',
            eqpCarSkins: 9,
            eqpRims: 3,
            eqpDecals: [1],
          }),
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
        },
        {
          assetId: 21,
          assetUniqueId: `${AssetType.CAR_SKIN}21`,
          assetName: 'Royal Fire',
          assetRarity: AssetRarity.COMMON,
          isNew: true,
          carAssetId: 14,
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

      expect(redis.delPattern).toHaveBeenCalledWith(
        `playerInventoryData:user:${USER_ID}:*`,
      );
    });

    it('updates the currently equipped car config when carAssetId/eqpCarSkins are omitted', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [{ eqpRims: 3 }],
      });

      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpRims: 3 },
      );
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('targets carAssetId and leaves inventory active car unchanged', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [{ carAssetId: 8, eqpRims: 3 }],
      });

      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        8,
        { eqpRims: 3 },
      );
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('sets inventory eqpCar from equipped_car', async () => {
      await service.updateByUserId(USER_ID, { equipped_car: 8 });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({ eqpCar: 8 }),
      );
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });

    it('sets eqpGlobalSkin and active car eqpCarSkins from equipped_globalSkin', async () => {
      await service.updateByUserId(USER_ID, { equipped_globalSkin: 9 });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({ eqpGlobalSkin: 9 }),
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpCarSkins: 9 },
      );
    });

    it('applies equipped_globalSkin to the newly equipped car in the same request', async () => {
      await service.updateByUserId(USER_ID, {
        equipped_car: 8,
        equipped_globalSkin: 9,
      });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({ eqpCar: 8, eqpGlobalSkin: 9 }),
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        8,
        { eqpCarSkins: 9 },
      );
    });

    it('clears isNew when equipped_globalSkin equips a new skin', async () => {
      await service.updateByUserId(USER_ID, { equipped_globalSkin: 21 });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({
          eqpGlobalSkin: 21,
          ownCarSkins: [
            { assetId: 9, isNew: false },
            { assetId: 21, isNew: false },
          ],
        }),
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpCarSkins: 21 },
      );
    });

    it('mirrors active-car car_configs eqpCarSkins onto inventory eqpGlobalSkin', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [{ carAssetId: 5, eqpCarSkins: 21 }],
      });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({
          eqpGlobalSkin: 21,
          ownCarSkins: [
            { assetId: 9, isNew: false },
            { assetId: 21, isNew: false },
          ],
        }),
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpCarSkins: 21 },
      );
    });

    it('rejects equipped_globalSkin the player does not own', async () => {
      await expect(
        service.updateByUserId(USER_ID, { equipped_globalSkin: 404 }),
      ).rejects.toThrow(BadRequestException);
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });

    it('resolves skin parent, mirrors eqpGlobalSkin for active car, and updates that car config', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [{ eqpCarSkins: 9 }],
      });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({ eqpGlobalSkin: 9 }),
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenCalledWith(
        USER_ID,
        5,
        { eqpCarSkins: 9 },
      );
    });

    it('updates multiple car configs in one request', async () => {
      await service.updateByUserId(USER_ID, {
        car_configs: [
          { carAssetId: 5, eqpRims: 3 },
          { carAssetId: 8, eqpUnderglow: 1 },
        ],
      });

      expect(carConfigService.updateByCarAssetId).toHaveBeenNthCalledWith(
        1,
        USER_ID,
        5,
        { eqpRims: 3 },
      );
      expect(carConfigService.updateByCarAssetId).toHaveBeenNthCalledWith(
        2,
        USER_ID,
        8,
        { eqpUnderglow: 1 },
      );
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('rejects car_configs that target a car the player does not own', async () => {
      await expect(
        service.updateByUserId(USER_ID, {
          car_configs: [{ carAssetId: 99, eqpRims: 3 }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(carConfigService.updateByCarAssetId).not.toHaveBeenCalled();
    });
  });

  describe('createDeafultInvPayload', () => {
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
      const payload = await service.createDeafultInvPayload(false);

      expect(payload.ownCharacters).toEqual([
        { assetId: 1, isNew: false },
        { assetId: 4, isNew: false },
      ]);
      expect(payload.ownTitles).toEqual([{ assetId: 2, isNew: false }]);
      expect(payload.ownHornSounds).toEqual([{ assetId: 1, isNew: false }]);
    });

    it('ignores asset types that are not inventory categories', async () => {
      const payload = await service.createDeafultInvPayload(false);

      expect(Object.values(payload).flat()).not.toContainEqual(
        expect.objectContaining({ assetType: AssetType.CURRENCY }),
      );
    });

    it('equips all default global slots that support defaultEquip', async () => {
      const payload = await service.createDeafultInvPayload(false);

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
      const payload = await service.createDeafultInvPayload(false);

      expect(payload.ownPlayerEmotes).toEqual([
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

      const payload = await service.createDeafultInvPayload(false);

      expect(payload.ownCharacters).toEqual([]);
      expect(payload.ownVictorySprays).toEqual([]);
      expect(payload.ownPlateNumbers).toEqual([]);
      expect(payload.eqpCharacter).toBeUndefined();
      expect(payload.eqpPlayerEmotes).toBeUndefined();
    });

    it('returns the cached default payload when fromCache is true', async () => {
      redis.get.mockResolvedValue(
        JSON.stringify({ ownCharacters: [{ assetId: 9, isNew: false }] }),
      );

      const payload = await service.createDeafultInvPayload(true);

      expect(payload.ownCharacters).toEqual([{ assetId: 9, isNew: false }]);
      expect(gameData.getAllDefaultAsset).not.toHaveBeenCalled();
    });

    it('loads default assets with comboItems included', async () => {
      await service.createDeafultInvPayload(false);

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

      const payload = await service.createDeafultInvPayload(false);

      expect(payload.ownCharacters).toEqual([{ assetId: 1, isNew: false }]);
      expect(payload.ownRims).toEqual([{ assetId: 3, isNew: false }]);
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
      expect(redis.delPattern).toHaveBeenCalledWith(
        `playerInventoryData:user:${USER_ID}:*`,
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
    it('creates inventory, car configs, and default asset job', async () => {
      repo.findByUserId.mockRejectedValue(new NotFoundException());
      gameData.getAllDefaultAsset.mockResolvedValue([
        {
          assetRefId: {
            assetType: AssetType.CAR_MODEL,
            assetId: 5,
            assetName: { en: 'x' },
          },
        },
        {
          assetRefId: {
            assetType: AssetType.CHARACTER,
            assetId: 1,
            assetName: { en: 'x' },
          },
        },
      ]);

      const created = await service.create(USER_ID);

      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: USER_ID,
          ownCars: [{ assetId: 5, isNew: false }],
        }),
      );
      expect(carConfigService.create).toHaveBeenCalledWith({
        userId: USER_ID,
        assetId: 5,
      });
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
