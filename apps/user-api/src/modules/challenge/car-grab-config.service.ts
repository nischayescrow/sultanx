import { Injectable, Logger } from '@nestjs/common';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { AssetData } from '@/modules/assetData/schemas/assetData.schema';
import { AssetDataService } from '@/modules/assetData/assetData.service';
import { CarService } from '@/modules/car/car.service';
import { DecalGeometryLike } from '@/modules/car-config/utils/decal-placement.util';
import { GameDataService } from '@/modules/gameData/gameData.service';
import { GameData } from '@/modules/gameData/schemas/gameData.schema';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { LocalizationService } from '@/modules/localization/localization.service';
import { GamemodeService } from '@/modules/gamemode/gamemode.service';
import { MongoEntity } from '@/types/common.type';
import { CarGrabConfigRepository } from './repositories/car-grab-config.repository';
import {
  CarGrabConfig,
  CarGrabStackEntry,
  CarGrabStackSource,
} from './schemas/car-grab-config.schema';
import { CarGrabClientConfig } from './types/challenge.type';
import {
  CarGrabStackClientItem,
  PromoCarIdentity,
  PromoComboChild,
  resolvePromoCarFromCombo,
} from './utils/car-grab-stack.util';
import { EMPTY_SLOT } from '../car-config/utils/slot-empty.util';

const FREE_TO_PLAY_IDENTITY = 'FreeToPlay';

export function emptyCarGrabClient(): CarGrabClientConfig {
  return {
    enabled: false,
    configVersion: 0,
    minPlayers: 0,
    everyNthChallenge: 0,
    announcementLeadSeconds: 0,
    previousWinnerDelaySeconds: 0,
    announcementText: '',
    stack: [],
  };
}

@Injectable()
export class CarGrabConfigService {
  private readonly logger = new Logger(CarGrabConfigService.name);

  constructor(
    private readonly carGrabConfigRepo: CarGrabConfigRepository,
    private readonly gameModeService: GamemodeService,
    private readonly gameDataService: GameDataService,
    private readonly assetDataService: AssetDataService,
    private readonly carService: CarService,
    private readonly localService: LocalizationService,
  ) {}

  /**
   * Latest active Drift Club car grab for GET /challenge/all.
   * That row is returned with enabled true. No active row, or a read failure, returns the disabled default.
   */
  async getClientConfig(lang: Language): Promise<CarGrabClientConfig> {
    try {
      const doc = await this.loadActive();
      if (!doc) return emptyCarGrabClient();

      let stack: CarGrabStackClientItem[] = [];
      try {
        stack = await this.resolveStack(doc.stack ?? [], lang);
      } catch (error) {
        this.logger.error(
          `Car grab stack resolve failed: ${this.errorText(error)}`,
        );
      }

      return {
        enabled: true,
        configVersion: doc.configVersion ?? 0,
        minPlayers: doc.minPlayers ?? 0,
        everyNthChallenge: doc.everyNthChallenge ?? 0,
        announcementLeadSeconds: doc.announcementLeadSeconds ?? 0,
        previousWinnerDelaySeconds: doc.previousWinnerDelaySeconds ?? 0,
        announcementText: this.text(doc.announcementText, lang),
        stack,
      };
    } catch (error) {
      this.logger.error(`getClientConfig failed: ${this.errorText(error)}`);
      return emptyCarGrabClient();
    }
  }

  private async loadActive(): Promise<MongoEntity<CarGrabConfig> | null> {
    const ids = await this.gameModeService.getIdsByIdentities([
      FREE_TO_PLAY_IDENTITY,
    ]);
    const gameModeId = ids.get(FREE_TO_PLAY_IDENTITY);
    if (!gameModeId) return null;
    return this.carGrabConfigRepo.findLatestActive(gameModeId);
  }

  private async resolveStack(
    stack: CarGrabStackEntry[],
    lang: Language,
  ): Promise<CarGrabStackClientItem[]> {
    const gameDataIds = stack
      .filter((entry) => entry?.source === CarGrabStackSource.GAME_DATA)
      .map((entry) => this.asId(entry.sourceId))
      .filter(Boolean);

    const gameDataById = await this.gameDataService.findManyByIds(
      gameDataIds,
      true,
    );

    const childIds = [...gameDataById.values()].flatMap((doc) =>
      (doc.comboItems ?? []).map((item) => this.asId(item.assetRefId)),
    );
    const parentIds = [...gameDataById.values()].map((doc) =>
      this.asId(doc.assetRefId),
    );
    const assetsById = await this.assetDataService.fetchFullDocsByMongoIds([
      ...childIds,
      ...parentIds,
    ]);

    const resolved: CarGrabStackClientItem[] = [];

    for (const entry of stack) {
      const item = await this.resolveEntry(
        entry,
        gameDataById,
        assetsById,
        lang,
      );

      // TEMPORARY (development only, remove before production):
      // Car grab still sends the combo underglow on the theme stack.
      // Force eqpUnderglow empty (-1, BF9) on every stack item until Unity
      // is ready to show the real combo underglow.
      if (item) {
        item.eqpUnderglow = EMPTY_SLOT;
      }

      if (item) resolved.push(item);
    }

    return resolved;
  }

  private async resolveEntry(
    entry: CarGrabStackEntry,
    gameDataById: Map<string, MongoEntity<GameData>>,
    assetsById: Map<string, MongoEntity<AssetData>>,
    lang: Language,
  ): Promise<CarGrabStackClientItem | null> {
    if (entry?.source !== CarGrabStackSource.GAME_DATA) {
      this.logger.warn(
        `Car grab stack source "${entry?.source}" is not resolved yet`,
      );

      return null;
    }

    const sourceId = this.asId(entry.sourceId);
    const gameData = gameDataById.get(sourceId);
    if (!gameData) {
      this.logger.warn(`Car grab gameData not found: ${sourceId}`);
      return null;
    }

    const comboAsset = assetsById.get(this.asId(gameData.assetRefId));
    if (!comboAsset || comboAsset.assetType !== AssetType.COMBO) {
      this.logger.warn(`Car grab gameData ${sourceId} is not a combo`);
      return null;
    }

    const children = (gameData.comboItems ?? [])
      .map((item) => assetsById.get(this.asId(item.assetRefId)))
      .filter((asset): asset is MongoEntity<AssetData> => Boolean(asset))
      .map((asset) => this.toChild(asset, lang));

    const skin = children.find(
      (child) => child.assetType === AssetType.CAR_SKIN,
    );

    const carChild = children.find(
      (child) => child.assetType === AssetType.CAR_MODEL,
    );

    const carAssetId = carChild?.assetId ?? skin?.parentAssetId ?? 0;
    const carModel = carChild
      ? {
          assetId: carChild.assetId,
          name: carChild.name,
          rarity: carChild.rarity,
        }
      : await this.loadCarModel(carAssetId, lang);
    const decalGeometry = await this.loadDecalGeometry(
      carModel?.assetId ?? carAssetId,
      lang,
    );

    return resolvePromoCarFromCombo({
      children,
      carModel,
      decalGeometry,
    });
  }

  private async loadCarModel(
    carAssetId: number,
    lang: Language,
  ): Promise<PromoCarIdentity | null> {
    if (!Number.isInteger(carAssetId) || carAssetId < 0) return null;

    const docs = await this.assetDataService.fetchFullDocs([
      { assetType: AssetType.CAR_MODEL, assetId: carAssetId },
    ]);
    const doc = docs.get(`${AssetType.CAR_MODEL}:${carAssetId}`);
    if (!doc) return { assetId: carAssetId, name: '', rarity: '' };

    return {
      assetId: doc.assetId,
      name: this.text(doc.assetName, lang),
      rarity: doc.rarity ?? '',
    };
  }

  private async loadDecalGeometry(
    carAssetId: number,
    lang: Language,
  ): Promise<DecalGeometryLike[]> {
    if (!Number.isInteger(carAssetId) || carAssetId < 0) return [];

    try {
      const car = await this.carService.findByAssetId(
        carAssetId,
        lang,
        undefined,
        true,
      );
      return car.data.defaultDecalGeometry ?? [];
    } catch (error) {
      this.logger.warn(
        `Car grab decal geometry missing for car ${carAssetId}: ${this.errorText(error)}`,
      );
      return [];
    }
  }

  private toChild(
    asset: MongoEntity<AssetData>,
    lang: Language,
  ): PromoComboChild {
    return {
      assetType: asset.assetType,
      assetId: asset.assetId,
      name: this.text(asset.assetName, lang),
      rarity: asset.rarity ?? '',
      parentAssetId: asset.metaData?.parentAssetId,
    };
  }

  private text(
    field: LocalizedText | null | undefined,
    lang: Language,
  ): string {
    const text = this.localService.translate(field as LocalizedText, lang);
    return typeof text === 'string' ? text : '';
  }

  private asId(value: unknown): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'bigint') {
      return String(value);
    }
    if (
      typeof value === 'object' &&
      value !== null &&
      'toHexString' in value &&
      typeof (value as { toHexString: () => string }).toHexString === 'function'
    ) {
      return (value as { toHexString: () => string }).toHexString();
    }
    return '';
  }

  private errorText(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return 'unknown error';
  }
}
