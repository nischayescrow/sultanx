import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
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
import { AssetType } from '../assetData/schemas/assetData.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';

const USER_ID = '507f1f77bcf86cd799439011';
const INVENTORY_ID = '507f1f77bcf86cd799439012';

const names: Record<string, Record<number, string>> = {
  [AssetType.CHARACTER]: { 1: 'Salik', 4: 'Habeeb' },
  [AssetType.BADGE]: { 2: 'Drift King', 9: 'Night Owl' },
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
  ownBadges: [
    { assetId: 2, isNew: false },
    { assetId: 9, isNew: true },
  ],
  eqpBadges: { 1: 2, 2: null, 3: null },
  ownPlayerEmotes: [{ assetId: 5, isNew: true }],
  eqpPlayerEmotes: { 1: null, 2: null, 3: null, 4: null, 5: null },
  ownTitles: [{ assetId: 2, isNew: false }],
  eqpTitle: null,
  ownCars: [
    { assetId: 5, isNew: false },
    { assetId: 8, isNew: false },
  ],
  eqpCar: 5,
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
  let carConfigService: { findByUserId: jest.Mock; create: jest.Mock };

  beforeEach(async () => {
    repo = {
      findByUserId: jest.fn().mockResolvedValue(baseInventory()),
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

    carConfigService = {
      findByUserId: jest.fn().mockResolvedValue({
        data: [
          carConfig(5, { eqpRims: 3, eqpCarSkins: 9, eqpDecals: [1] }),
          carConfig(8),
        ],
      }),
      create: jest.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlayerInventoryService,
        { provide: PlayerInventoryRepository, useValue: repo },
        { provide: RedisService, useValue: redis },
        { provide: GameDataService, useValue: gameData },
        { provide: CarConfigService, useValue: carConfigService },
        { provide: UserService, useValue: { findAll: jest.fn() } },
        {
          provide: AssetDataService,
          useValue: {
            fetchFullDocs: jest.fn().mockImplementation(mockFetchFullDocs),
          },
        },
        {
          provide: GameSettingService,
          useValue: {
            getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
          },
        },
        { provide: QueueService, useValue: { addJob: jest.fn() } },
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
          isNew: false,
        },
        {
          assetId: 4,
          assetUniqueId: `${AssetType.CHARACTER}4`,
          assetName: 'Habeeb',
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
          isNew: false,
        },
      ]);
      expect(data.equipped_title).toBeNull();
    });

    it('returns badge slots 1-3 and emote slots 1-5', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.equipped_badges).toEqual({
        1: 2,
        2: null,
        3: null,
      });
      expect(Object.keys(data.equipped_playerEmotes as object)).toEqual([
        '1',
        '2',
        '3',
        '4',
        '5',
      ]);
    });

    it('joins the per-car loadout into owned cars; equipped car is assetId only', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.equipped_car).toBe(5);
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

    it('resolves the car each owned skin belongs to', async () => {
      const { data } = await service.findByUserId(USER_ID, Language.ENGLISH);

      expect(data.owned_carSkins).toEqual([
        {
          assetId: 9,
          assetUniqueId: `${AssetType.CAR_SKIN}9`,
          assetName: 'Sand Storm Skin',
          isNew: false,
          carAssetId: 5,
        },
        {
          assetId: 21,
          assetUniqueId: `${AssetType.CAR_SKIN}21`,
          assetName: 'Royal Fire',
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

    it('writes badge slots as separate paths and keeps untouched slots', async () => {
      await service.updateByUserId(USER_ID, { equipped_badges: { 2: 9 } });

      expect(repo.update).toHaveBeenCalledWith(INVENTORY_ID, {
        'eqpBadges.1': 2,
        'eqpBadges.2': 9,
        'eqpBadges.3': null,
        ownBadges: [
          { assetId: 2, isNew: false },
          { assetId: 9, isNew: false },
        ],
      });
    });

    it('clears a badge slot with null', async () => {
      await service.updateByUserId(USER_ID, { equipped_badges: { 1: null } });

      expect(repo.update).toHaveBeenCalledWith(
        INVENTORY_ID,
        expect.objectContaining({ 'eqpBadges.1': null }),
      );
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

    it('rejects a badge slot outside 1-3', async () => {
      await expect(
        service.updateByUserId(USER_ID, {
          equipped_badges: { 9: 2 } as never,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a badge the player does not own', async () => {
      await expect(
        service.updateByUserId(USER_ID, { equipped_badges: { 1: 404 } }),
      ).rejects.toThrow(BadRequestException);
    });

    it('invalidates the garage payload after an equip', async () => {
      await service.updateByUserId(USER_ID, { equipped_character: 4 });

      expect(redis.delPattern).toHaveBeenCalledWith(
        `playerInventoryData:user:${USER_ID}:*`,
      );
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
        defaultAsset(AssetType.BADGE, 7),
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

    it('equips all default global slots except badge and title', async () => {
      const payload = await service.createDeafultInvPayload(false);

      expect(payload.eqpCharacter).toBe(1);
      expect(payload.eqpAvatar).toBe(1);
      expect(payload.eqpAvatarFrame).toBe(1);
      expect(payload.eqpNameFrame).toBe(1);
      expect(payload.eqpVictorySpray).toBe(1);
      expect(payload.eqpCompanion).toBe(1);
      expect(payload.eqpCar).toBe(5);
      expect(payload.eqpTitle).toBeUndefined();
      expect(payload.eqpBadges).toBeUndefined();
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
  });
});
