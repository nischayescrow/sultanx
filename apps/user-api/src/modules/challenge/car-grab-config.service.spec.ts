import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { CarGrabConfigService } from './car-grab-config.service';
import { CarGrabStackSource } from './schemas/car-grab-config.schema';

describe('CarGrabConfigService', () => {
  const lang = Language.ENGLISH;
  const gameModeId = '664f0c2a9b1e4a0012ab34cd';
  const comboId = '664f0c2a9b1e4a0012ab34ce';
  const skinMongoId = '664f0c2a9b1e4a0012ab34cf';
  const comboAssetId = '664f0c2a9b1e4a0012ab34d0';

  function service(overrides?: {
    config?: Record<string, unknown> | null;
    gameData?: Map<string, unknown>;
    assets?: Map<string, unknown>;
  }) {
    const repo = {
      findLatestActive: jest.fn().mockResolvedValue(
        overrides && 'config' in overrides
          ? overrides.config
          : {
              configVersion: 3,
              minPlayers: 4,
              everyNthChallenge: 7,
              announcementLeadSeconds: 30,
              previousWinnerDelaySeconds: 10,
              announcementText: { en: 'Trial car ahead', ar: 'سيارة' },
              stack: [
                { source: CarGrabStackSource.GAME_DATA, sourceId: comboId },
              ],
            },
      ),
    };
    const gameModeService = {
      getIdsByIdentities: jest
        .fn()
        .mockResolvedValue(new Map([['FreeToPlay', gameModeId]])),
    };
    const gameDataService = {
      findManyByIds: jest.fn().mockResolvedValue(
        overrides?.gameData ??
          new Map([
            [
              comboId,
              {
                assetRefId: comboAssetId,
                comboItems: [{ assetRefId: skinMongoId, quantity: 1 }],
              },
            ],
          ]),
      ),
    };
    const assetDataService = {
      fetchFullDocsByMongoIds: jest.fn().mockResolvedValue(
        overrides?.assets ??
          new Map([
            [
              comboAssetId,
              {
                assetType: AssetType.COMBO,
                assetId: 1,
                assetName: { en: 'Pack', ar: 'Pack' },
              },
            ],
            [
              skinMongoId,
              {
                assetType: AssetType.CAR_SKIN,
                assetId: 44,
                assetName: { en: 'Stallion Standard', ar: 'ستاليون' },
                rarity: 'common',
                metaData: { parentAssetId: 12 },
              },
            ],
          ]),
      ),
      fetchFullDocs: jest.fn().mockResolvedValue(
        new Map([
          [
            'car_model:12',
            {
              assetType: AssetType.CAR_MODEL,
              assetId: 12,
              assetName: { en: 'Dune Beast', ar: 'وحش' },
              rarity: 'epic',
            },
          ],
        ]),
      ),
    };
    const carService = {
      findByAssetId: jest.fn().mockResolvedValue({
        data: { defaultDecalGeometry: [] },
      }),
    };
    const localService = {
      translate: jest.fn((field: { en?: string } | null, language: Language) => {
        if (!field) return '';
        return field[language] ?? field.en ?? '';
      }),
    };

    const svc = new CarGrabConfigService(
      repo as never,
      gameModeService as never,
      gameDataService as never,
      assetDataService as never,
      carService as never,
      localService as never,
    );

    return { svc, repo, gameDataService, carService };
  }

  it('returns disabled defaults when no active config exists', async () => {
    const { svc } = service({ config: null });

    await expect(svc.getClientConfig(lang)).resolves.toEqual({
      enabled: false,
      configVersion: 0,
      minPlayers: 0,
      everyNthChallenge: 0,
      announcementLeadSeconds: 0,
      previousWinnerDelaySeconds: 0,
      announcementText: '',
      stack: [],
    });
  });

  it('resolves a gameData combo and defaults missing accessories', async () => {
    const { svc, carService } = service();

    const result = await svc.getClientConfig(lang);

    expect(result.enabled).toBe(true);
    expect(result.configVersion).toBe(3);
    expect(result.announcementText).toBe('Trial car ahead');
    expect(result.stack).toEqual([
      {
        skinAssetId: 44,
        skinAssetName: 'Stallion Standard',
        skinAssetRarity: 'common',
        carAssetId: 12,
        carAssetName: 'Dune Beast',
        carAssetRarity: 'epic',
        eqpDecals: [],
        eqpRims: -1,
        eqpExhaustFx: -1,
        eqpUnderglow: -1,
        eqpPlateNumber: null,
        eqpDriftTail: -1,
        eqpEngineSound: -1,
        eqpHornSound: -1,
      },
    ]);
    expect(carService.findByAssetId).toHaveBeenCalledWith(12, lang, undefined, true);
  });

  it('loads a car model whose assetId is 0', async () => {
    const { svc } = service({
      assets: new Map([
        [
          comboAssetId,
          {
            assetType: AssetType.COMBO,
            assetId: 1,
            assetName: { en: 'Pack', ar: 'Pack' },
          },
        ],
        [
          skinMongoId,
          {
            assetType: AssetType.CAR_SKIN,
            assetId: 0,
            assetName: { en: 'Stallion Standard', ar: 'ستاليون' },
            rarity: 'common',
            metaData: { parentAssetId: 0 },
          },
        ],
      ]),
    });

    const assetDataService = (svc as unknown as {
      assetDataService: { fetchFullDocs: jest.Mock };
    }).assetDataService;
    assetDataService.fetchFullDocs.mockResolvedValue(
      new Map([
        [
          'car_model:0',
          {
            assetType: AssetType.CAR_MODEL,
            assetId: 0,
            assetName: { en: 'Stallion', ar: 'ستاليون' },
            rarity: 'common',
          },
        ],
      ]),
    );

    const result = await svc.getClientConfig(lang);

    expect(assetDataService.fetchFullDocs).toHaveBeenCalledWith([
      { assetType: AssetType.CAR_MODEL, assetId: 0 },
    ]);
    expect(result.stack[0]).toMatchObject({
      skinAssetId: 0,
      skinAssetName: 'Stallion Standard',
      carAssetId: 0,
      carAssetName: 'Stallion',
      carAssetRarity: 'common',
    });
  });

  it('skips a missing combo and still returns the published config', async () => {
    const { svc } = service({ gameData: new Map() });

    const result = await svc.getClientConfig(lang);

    expect(result.enabled).toBe(true);
    expect(result.configVersion).toBe(3);
    expect(result.stack).toEqual([]);
  });

  it('returns disabled defaults when the mode lookup fails', async () => {
    const { svc, repo } = service();
    repo.findLatestActive.mockRejectedValue(new Error('mongo down'));

    const result = await svc.getClientConfig(lang);

    expect(result.enabled).toBe(false);
    expect(result.stack).toEqual([]);
  });
});
