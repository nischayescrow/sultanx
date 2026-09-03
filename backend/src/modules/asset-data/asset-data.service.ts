import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Language } from '@/types/common.type';
import { CarService } from '../car/car.service';
import { GameDataService } from '../game-data/game-data.service';
import { LocalizationService } from '../localization/localization.service';
import { LocalizedTextType } from '../localization/types/localized.type';
import { RedisService } from '../redis/redis.service';
import {
  AssetMetaDataDto,
  CreateAssetDataDto,
  UpdateAssetDataDto,
} from './dto/create-asset-data.dto';
import { AssetDataRepository } from './repositories/assetData.repository';
import {
  AssetData,
  AssetRarity,
  AssetType,
  CurrencyType,
  PlateDistribution,
  PlateOwnershipModel,
  PlateTier,
} from './schemas/assetData.schema';
import { AssetDataSearchFilters } from './repositories/assetData.repository';
import {
  AssetDataDoc,
  AssetDataFindAllResType,
  AssetDataFullDoc,
  AssetDataPayload,
  AssetMetaDataDoc,
  AssetMetaDataPayload,
} from './types/assetData.type';
import { MongoEntity } from '../../types/common.type';

@Injectable()
export class AssetDataService {
  constructor(
    private readonly assetDataRepo: AssetDataRepository,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    @Inject(forwardRef(() => CarService))
    private readonly carService: CarService,
  ) {}

  async existsByTypeAndId(
    assetType: AssetType,
    assetId: number,
  ): Promise<boolean> {
    return Boolean(
      await this.assetDataRepo.findByTypeAndId(assetType, assetId),
    );
  }

  async findByTypeAndAssetId(assetType: AssetType, assetId: number) {
    return this.assetDataRepo.findByTypeAndId(assetType, assetId);
  }

  async findIdsByFilters(filters: {
    assetType?: AssetType;
    rarity?: AssetRarity;
  }): Promise<string[]> {
    return this.assetDataRepo.findIdsByFilters(filters);
  }

  async findById(id: string): Promise<{ data: AssetDataFullDoc }> {
    const assetId = id.trim();
    let asset: MongoEntity<AssetData> | null = null;
    const cached = await this.redisService.get(`assetData:${assetId}`);

    if (cached) asset = JSON.parse(cached) as MongoEntity<AssetData>;
    if (!asset) {
      asset = await this.assetDataRepo.findById(assetId);
      await this.redisService.set(`assetData:${assetId}`, asset);
    }

    return { data: this.toFullDocument(asset) };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<AssetDataFindAllResType> {
    const assets = await this.assetDataRepo.findAll(limit, page, all);

    return {
      data: assets.data.map((asset) => this.toEnglishDocument(asset)),
      total: assets.total,
      page,
      limit,
    };
  }

  async search(
    params: AssetDataSearchFilters & { limit?: number; page?: number },
  ): Promise<AssetDataFindAllResType> {
    const limit = params.limit ?? 10;
    const page = params.page ?? 0;
    const assets = await this.assetDataRepo.search(
      {
        text: params.text,
        assetType: params.assetType,
        currencyType: params.currencyType,
        rarity: params.rarity,
        isActive: params.isActive,
      },
      limit,
      page,
    );

    return {
      data: assets.data.map((asset) => this.toEnglishDocument(asset)),
      total: assets.total,
      page,
      limit,
    };
  }

  async create(dto: CreateAssetDataDto) {
    this.validateCurrency(dto.assetType, dto.currencyType);
    this.validateMetaData(dto.metaData);

    const assetName = dto.assetName.trim();
    const description = dto.description?.trim();

    const existing = await this.assetDataRepo.findByTypeAndId(
      dto.assetType,
      dto.assetId,
    );

    if (existing) {
      throw new BadRequestException(
        'An asset with this asset type and asset id already exists!',
      );
    }

    if (dto.assetType === AssetType.CAR_MODEL) {
      await this.validateCarModelAssetId(dto.assetId);
    }

    const payload: AssetDataPayload = {
      assetName: await this.localize(assetName),
      assetType: dto.assetType,
      assetId: dto.assetId,
      description: description ? await this.localize(description) : null,
      rarity: dto.rarity,
      isActive: dto.isActive ?? false,
    };

    if (dto.currencyType !== undefined) payload.currencyType = dto.currencyType;

    const metaData = this.toMetaDataPayload(dto.metaData);
    if (metaData) payload.metaData = metaData;

    const created = await this.assetDataRepo.create(payload);
    await this.invalidateCaches(
      String(created._id),
      dto.assetType,
      dto.assetId,
    );

    return { message: 'Asset data created successfully' };
  }

  async updateById(id: string, dto: UpdateAssetDataDto) {
    const assetId = id.trim();
    const current = await this.assetDataRepo.findById(assetId);
    const assetType = dto.assetType ?? current.assetType;
    const currencyType =
      dto.currencyType !== undefined ? dto.currencyType : current.currencyType;
    this.validateCurrency(assetType, currencyType);

    if (dto.isActive === false && current.isActive) {
      if (await this.gameDataService.hasActiveLinkedByAssetRefId(assetId)) {
        throw new BadRequestException(
          'An active game data is linked to this asset. Deactivate the game data first, then deactivate the asset data.',
        );
      }
    }

    if (dto.assetType !== undefined || dto.assetId !== undefined) {
      const duplicate = await this.assetDataRepo.findByTypeAndId(
        assetType,
        dto.assetId ?? current.assetId,
      );
      if (duplicate && String(duplicate._id) !== assetId) {
        throw new BadRequestException(
          'An asset with this asset type and asset id already exists!',
        );
      }
    }

    if (
      assetType === AssetType.CAR_MODEL &&
      (dto.assetId !== undefined || dto.assetType !== undefined)
    ) {
      await this.validateCarModelAssetId(dto.assetId ?? current.assetId);
    }

    if (dto.metaData !== undefined) {
      this.validateMetaData(dto.metaData);
    }

    const payload: Partial<AssetDataPayload> = {
      assetType: dto.assetType,
      assetId: dto.assetId,
      rarity: dto.rarity,
      isActive: dto.isActive,
    };

    if (dto.assetName !== undefined) {
      payload.assetName = await this.localize(dto.assetName.trim());
    }
    if (dto.description !== undefined) {
      const description = dto.description.trim();
      payload.description = description
        ? await this.localize(description)
        : null;
    }
    if (
      dto.assetType === AssetType.CURRENCY ||
      dto.currencyType !== undefined
    ) {
      payload.currencyType = currencyType;
    } else if (dto.assetType !== undefined) {
      payload.currencyType = undefined;
    }

    if (dto.metaData !== undefined) {
      const nextMeta = this.toMetaDataPayload(dto.metaData);
      // Empty metaData {} must not wipe existing fields (ValidationPipe
      // turns {} into a DTO instance with all keys undefined).
      if (nextMeta) {
        const currentMeta = this.toMetaDataPayload(
          current.metaData as AssetMetaDataDto | undefined,
        );
        payload.metaData = { ...(currentMeta ?? {}), ...nextMeta };
      }
    }

    await this.assetDataRepo.update(assetId, payload);

    await this.invalidateCaches(
      assetId,
      dto.assetType ?? current.assetType,
      dto.assetId ?? current.assetId,
      current.assetType,
      current.assetId,
    );
    return { message: 'Asset data updated successfully' };
  }

  async deleteById(id: string) {
    const assetId = id.trim();

    if (await this.gameDataService.isLinkedByAssetRefId(assetId)) {
      throw new BadRequestException(
        'Game data is linked to this asset. Delete the linked game data first, then delete the asset data.',
      );
    }

    const current = await this.assetDataRepo.findById(assetId);
    await this.assetDataRepo.deleteById(assetId);
    await this.invalidateCaches(
      assetId,
      current.assetType,
      current.assetId,
    );
    return { message: 'Asset data deleted successfully' };
  }

  private async validateCarModelAssetId(assetId: number): Promise<void> {
    const carExists = await this.carService.existsByAssetId(assetId);
    if (!carExists) {
      throw new BadRequestException('No car exists with the given asset id!');
    }
  }

  private validateMetaData(metaData?: AssetMetaDataDto): void {
    if (!metaData) return;

    if (
      metaData.parentAssetId !== undefined &&
      (!Number.isInteger(metaData.parentAssetId) || metaData.parentAssetId < 0)
    ) {
      throw new BadRequestException(
        'Parent asset id must be a non-negative integer!',
      );
    }
  }

  private toMetaDataPayload(
    metaData?: AssetMetaDataDto | AssetMetaDataPayload | null,
  ): AssetMetaDataPayload | undefined {
    if (!metaData) return undefined;

    const payload: AssetMetaDataPayload = {};
    if (
      metaData.parentAssetId !== undefined &&
      metaData.parentAssetId !== null &&
      !Number.isNaN(Number(metaData.parentAssetId))
    ) {
      payload.parentAssetId = Number(metaData.parentAssetId);
    }
    if (metaData.plateTier) {
      payload.plateTier = metaData.plateTier;
    }
    if (metaData.plateDistribution) {
      payload.plateDistribution = metaData.plateDistribution;
    }
    if (metaData.plateOwnershipModel) {
      payload.plateOwnershipModel = metaData.plateOwnershipModel;
    }
    if (metaData.displayNumber !== undefined && metaData.displayNumber !== null) {
      const displayNumber = String(metaData.displayNumber).trim();
      if (displayNumber) payload.displayNumber = displayNumber;
    }
    if (
      metaData.globalSupply !== undefined &&
      metaData.globalSupply !== null &&
      !Number.isNaN(Number(metaData.globalSupply))
    ) {
      payload.globalSupply = Number(metaData.globalSupply);
    }

    return Object.keys(payload).length > 0 ? payload : undefined;
  }

  private toMetaDataDoc(
    metaData?: AssetData['metaData'],
  ): AssetMetaDataDoc | undefined {
    if (!metaData) return undefined;

    const doc: AssetMetaDataDoc = {};
    if (metaData.parentAssetId !== undefined) {
      doc.parentAssetId = metaData.parentAssetId;
    }
    if (metaData.plateTier !== undefined) {
      doc.plateTier = metaData.plateTier;
    }
    if (metaData.plateDistribution !== undefined) {
      doc.plateDistribution = metaData.plateDistribution;
    }
    if (metaData.plateOwnershipModel !== undefined) {
      doc.plateOwnershipModel = metaData.plateOwnershipModel;
    }
    if (metaData.displayNumber !== undefined) {
      doc.displayNumber = metaData.displayNumber;
    }
    if (metaData.globalSupply !== undefined) {
      doc.globalSupply = metaData.globalSupply;
    }

    return Object.keys(doc).length > 0 ? doc : undefined;
  }

  private validateCurrency(
    assetType: AssetType,
    currencyType?: CurrencyType,
  ): void {
    if (assetType === AssetType.CURRENCY && currencyType === undefined) {
      throw new BadRequestException(
        'Currency type is required for currency assets!',
      );
    }
    if (assetType !== AssetType.CURRENCY && currencyType !== undefined) {
      throw new BadRequestException(
        'Currency type is only allowed for currency assets!',
      );
    }
  }

  private async localize(text: string): Promise<LocalizedTextType> {
    return {
      en: text,
      ar: await this.localService.translateText(text, Language.ARABIC),
    };
  }

  private toFullDocument(asset: MongoEntity<AssetData>): AssetDataFullDoc {
    return {
      id: String(asset._id),
      assetName: asset.assetName as LocalizedTextType,
      assetType: asset.assetType,
      currencyType: asset.currencyType,
      assetId: asset.assetId,
      description: asset.description as LocalizedTextType | null,
      rarity: asset.rarity,
      metaData: this.toMetaDataDoc(asset.metaData),
      isActive: asset.isActive,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
    };
  }

  private toEnglishDocument(asset: MongoEntity<AssetData>): AssetDataDoc {
    return {
      ...this.toFullDocument(asset),
      assetName: asset.assetName.en,
      description: asset.description?.en ?? null,
    };
  }

  private async invalidateCaches(
    id?: string,
    assetType?: AssetType,
    assetId?: number,
    prevAssetType?: AssetType,
    prevAssetId?: number,
  ): Promise<void> {
    const typeKeys = new Set<string>();
    if (assetType !== undefined && assetId !== undefined) {
      typeKeys.add(`assetData:type:${assetType}:${assetId}`);
    }
    if (prevAssetType !== undefined && prevAssetId !== undefined) {
      typeKeys.add(`assetData:type:${prevAssetType}:${prevAssetId}`);
    }

    await Promise.all([
      id ? this.redisService.del(`assetData:${id}`) : Promise.resolve(),
      ...[...typeKeys].map((key) => this.redisService.del(key)),
      this.redisService.delPattern('assetData:*'),
      this.redisService.delPattern('gameData:*'),
      this.redisService.delPattern('store:list:*'),
      this.redisService.delPattern('achievement:*'),
      this.redisService.delPattern('achievement-progress:*'),
      this.redisService.delPattern('playerInventoryData:*'),
      this.redisService.delPattern('dailyRewardData:*'),
      this.redisService.delPattern('getDailyReward:user:*'),
      this.redisService.delPattern('playerLevelData:*'),
      this.redisService.delPattern('playerRank:*'),
    ]);
  }

  async seedDemoAuctionPlate(): Promise<{ assetId: number; mongoId: string }> {
    const seed = {
      assetId: 9001,
      displayNumber: '1',
      plateTier: PlateTier.ULTRA_RARE,
      plateDistribution: PlateDistribution.AUCTION,
      plateOwnershipModel: PlateOwnershipModel.SEASONAL_LEASE,
      globalSupply: 1,
    };

    const existing = await this.assetDataRepo.findByTypeAndId(
      AssetType.NUMBER_PLATE_NUMBER,
      seed.assetId,
    );

    if (existing) {
      return { assetId: seed.assetId, mongoId: String(existing._id) };
    }

    const created = await this.assetDataRepo.create({
      assetName: await this.localize('Plate #1'),
      assetType: AssetType.NUMBER_PLATE_NUMBER,
      assetId: seed.assetId,
      description: await this.localize('Demo ultra-rare auction plate'),
      rarity: AssetRarity.LEGENDARY,
      isActive: true,
      metaData: {
        plateTier: seed.plateTier,
        plateDistribution: seed.plateDistribution,
        plateOwnershipModel: seed.plateOwnershipModel,
        displayNumber: seed.displayNumber,
        globalSupply: seed.globalSupply,
      },
    });

    await this.invalidateCaches(
      String(created._id),
      AssetType.NUMBER_PLATE_NUMBER,
      seed.assetId,
    );
    return { assetId: seed.assetId, mongoId: String(created._id) };
  }
}
