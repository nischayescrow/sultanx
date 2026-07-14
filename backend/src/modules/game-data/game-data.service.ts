import { BadRequestException, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { AssetDataService } from '../asset-data/asset-data.service';
import {
  AssetDataDoc,
  AssetDataFullDoc,
} from '../asset-data/types/assetData.type';
import { RedisService } from '../redis/redis.service';
import {
  CreateGameDataDto,
  UpdateGameDataDto,
} from './dto/create-game-data.dto';
import { GameMetaDataDto } from './dto/game-meta-data.dto';
import { GameDataRepository } from './repositories/gameData.repository';
import { GameData } from './schemas/gameData.schema';
import {
  GameDataDoc,
  GameDataFindAllResType,
  GameDataFullDoc,
  GameDataPayload,
  GameMetaDataPayload,
} from './types/gameData.type';
import { MongoEntity } from '../../types/common.type';

@Injectable()
export class GameDataService {
  constructor(
    private readonly gameDataRepo: GameDataRepository,
    private readonly assetDataService: AssetDataService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: GameDataFullDoc }> {
    const gameDataId = id.trim();
    let gameData: MongoEntity<GameData> | null = null;
    const cached = await this.redisService.get(`gameData:${gameDataId}`);

    if (cached) gameData = JSON.parse(cached) as MongoEntity<GameData>;
    if (!gameData) {
      gameData = await this.gameDataRepo.findById(gameDataId);
      await this.redisService.set(`gameData:${gameDataId}`, gameData);
    }

    return { data: await this.toFullDocument(gameData) };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<GameDataFindAllResType> {
    const gameData = await this.gameDataRepo.findAll(limit, page, all);
    return {
      data: await Promise.all(
        gameData.data.map((document) => this.toEnglishDocument(document)),
      ),
      total: gameData.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<GameDataFindAllResType> {
    const gameData = await this.gameDataRepo.search(text.trim(), limit, page);
    return {
      data: await Promise.all(
        gameData.data.map((document) => this.toEnglishDocument(document)),
      ),
      total: gameData.total,
      page,
      limit,
    };
  }

  async create(dto: CreateGameDataDto) {
    await this.validateRelations(dto.assetRefId, dto.metaData);
    const payload: GameDataPayload = {
      source: dto.source,
      assetRefId: new Types.ObjectId(dto.assetRefId),
      quantity: dto.quantity,
      isConsumable: dto.isConsumable ?? false,
      isTradable: dto.isTradable ?? false,
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      metaData: this.toMetaDataPayload(dto.metaData),
      isActive: dto.isActive ?? false,
    };

    await this.gameDataRepo.create(payload);
    await this.invalidateCaches();
    return { message: 'Game data created successfully' };
  }

  async updateById(id: string, dto: UpdateGameDataDto) {
    const gameDataId = id.trim();
    const current = await this.gameDataRepo.findById(gameDataId);
    if (dto.assetRefId !== undefined || dto.metaData !== undefined) {
      await this.validateRelations(dto.assetRefId, dto.metaData);
    }

    const payload: Partial<GameDataPayload> = {
      source: dto.source,
      assetRefId: dto.assetRefId
        ? new Types.ObjectId(dto.assetRefId)
        : undefined,
      quantity: dto.quantity,
      isConsumable: dto.isConsumable,
      isTradable: dto.isTradable,
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : undefined,
      isActive: dto.isActive,
    };

    if (dto.metaData !== undefined) {
      payload.metaData = {
        carRefId: current.metaData?.carRefId,
        carAssetRefId: current.metaData?.carAssetRefId,
        decalAssetIds: current.metaData?.decalAssetIds,
        ...this.toMetaDataPayload(dto.metaData),
      };
    }

    await this.gameDataRepo.update(gameDataId, payload);
    await this.invalidateCaches(gameDataId);
    return { message: 'Game data updated successfully' };
  }

  async deleteById(id: string) {
    const gameDataId = id.trim();
    await this.gameDataRepo.deleteById(gameDataId);
    await this.invalidateCaches(gameDataId);
    return { message: 'Game data deleted successfully' };
  }

  async getGameAndAssetData(id: string): Promise<GameDataFullDoc> {
    return (await this.findById(id)).data;
  }

  async getAllDefaultAssets(): Promise<GameDataDoc[]> {
    const documents = await this.gameDataRepo.getAllDefaultAssets();
    return Promise.all(
      documents.map((document) => this.toEnglishDocument(document)),
    );
  }

  private async validateRelations(
    assetRefId?: string,
    metaData?: GameMetaDataDto,
  ): Promise<void> {
    const assetIds = [
      assetRefId,
      metaData?.carAssetRefId,
      ...(metaData?.decalAssetIds ?? []),
    ].filter((value): value is string => Boolean(value));

    await Promise.all(
      [...new Set(assetIds)].map((assetId) =>
        this.assetDataService.findById(assetId),
      ),
    );

    if (
      metaData?.carRefId &&
      !(await this.gameDataRepo.carExists(metaData.carRefId))
    ) {
      throw new BadRequestException('Referenced car not found!');
    }
  }

  private toMetaDataPayload(metaData?: GameMetaDataDto): GameMetaDataPayload {
    if (!metaData) return {};
    return {
      carRefId: metaData.carRefId
        ? new Types.ObjectId(metaData.carRefId)
        : undefined,
      carAssetRefId: metaData.carAssetRefId
        ? new Types.ObjectId(metaData.carAssetRefId)
        : undefined,
      decalAssetIds: metaData.decalAssetIds?.map(
        (id) => new Types.ObjectId(id),
      ),
    };
  }

  private async toFullDocument(
    gameData: MongoEntity<GameData>,
  ): Promise<GameDataFullDoc> {
    const asset = await this.assetDataService.findById(
      String(gameData.assetRefId),
    );
    return {
      id: String(gameData._id),
      source: gameData.source,
      assetRefId: String(gameData.assetRefId),
      assetData: asset.data,
      quantity: gameData.quantity,
      isConsumable: gameData.isConsumable,
      isTradable: gameData.isTradable,
      expiresAt: gameData.expiresAt,
      metaData: {
        carRefId: gameData.metaData?.carRefId?.toString(),
        carAssetRefId: gameData.metaData?.carAssetRefId?.toString(),
        decalAssetIds: gameData.metaData?.decalAssetIds?.map(String),
      },
      isActive: gameData.isActive,
      createdAt: gameData.createdAt,
      updatedAt: gameData.updatedAt,
    };
  }

  private async toEnglishDocument(
    gameData: MongoEntity<GameData>,
  ): Promise<GameDataDoc> {
    const full = await this.toFullDocument(gameData);
    return {
      ...full,
      assetData: this.toEnglishAsset(full.assetData),
      assetName: full.assetData.assetName.en,
    };
  }

  private toEnglishAsset(asset: AssetDataFullDoc): AssetDataDoc {
    return {
      ...asset,
      assetName: asset.assetName.en,
      description: asset.description?.en ?? null,
    };
  }

  private async invalidateCaches(id?: string): Promise<void> {
    await Promise.all([
      id ? this.redisService.del(`gameData:${id}`) : Promise.resolve(),
      this.redisService.del('gameData:default'),
      this.redisService.delPattern('gameData:all:*'),
      this.redisService.delPattern('achievement:*'),
      this.redisService.delPattern('dailyRewardData:*'),
      this.redisService.delPattern('getDailyReward:user:*'),
    ]);
  }
}
