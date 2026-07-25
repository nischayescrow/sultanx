import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { isValidObjectId, Types } from 'mongoose';
import { GameDataService } from '../game-data/game-data.service';
import { RedisService } from '../redis/redis.service';
import { CreateStoreDto, UpdateStoreDto } from './dto/create-store.dto';
import { StoreRepository } from './repositories/store.repository';
import { Store } from './schemas/store.schema';
import {
  StoreDoc,
  StoreFindAllResType,
  StoreFullDoc,
  StorePayload,
} from './types/store.type';
import { MongoEntity } from '../../types/common.type';
import { GameDataSource } from '../game-data/schemas/gameData.schema';

@Injectable()
export class StoreService {
  constructor(
    private readonly storeRepo: StoreRepository,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: StoreFullDoc }> {
    const storeId = id.trim();
    let store: MongoEntity<Store> | null = null;
    const cached = await this.redisService.get(`store:${storeId}`);

    if (cached) store = JSON.parse(cached) as MongoEntity<Store>;
    if (!store) {
      store = await this.storeRepo.findById(storeId);
      await this.redisService.set(`store:${storeId}`, store);
    }

    return { data: await this.toFullDocument(store) };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<StoreFindAllResType> {
    const stores = await this.storeRepo.findAll(limit, page, all);

    return {
      data: stores.data.map((store) => this.toListDocument(store)),
      total: stores.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<StoreFindAllResType> {
    const stores = await this.storeRepo.search(text.trim(), limit, page);

    return {
      data: stores.data.map((store) => this.toListDocument(store)),
      total: stores.total,
      page,
      limit,
    };
  }

  async create(dto: CreateStoreDto) {
    await this.validateGameDataId(dto.gameDataId);

    const payload: StorePayload = {
      gameDataId: new Types.ObjectId(dto.gameDataId.trim()),
      isFree: dto.isFree ?? false,
      isLimited: dto.isLimited ?? false,
      sortOrder: dto.sortOrder ?? 0,
      isActive: dto.isActive ?? false,
    };

    if (dto.rcPrice !== undefined) payload.rcPrice = dto.rcPrice;
    if (dto.rgPrice !== undefined) payload.rgPrice = dto.rgPrice;
    if (dto.discountPercent !== undefined) {
      payload.discountPercent = dto.discountPercent;
    }

    await this.storeRepo.create(payload);
    await this.invalidateListCaches();

    return { message: 'Store item created successfully' };
  }

  async updateById(id: string, dto: UpdateStoreDto) {
    const storeId = id.trim();
    await this.storeRepo.findById(storeId);

    const payload: Partial<StorePayload> = {
      isFree: dto.isFree,
      isLimited: dto.isLimited,
      sortOrder: dto.sortOrder,
      isActive: dto.isActive,
      rcPrice: dto.rcPrice,
      rgPrice: dto.rgPrice,
      discountPercent: dto.discountPercent,
    };

    if (dto.gameDataId !== undefined) {
      await this.validateGameDataId(dto.gameDataId);
      payload.gameDataId = new Types.ObjectId(dto.gameDataId.trim());
    }

    await this.storeRepo.update(storeId, payload);
    await this.invalidateCaches(storeId);

    return { message: 'Store item updated successfully' };
  }

  async deleteById(id: string) {
    const storeId = id.trim();
    await this.storeRepo.deleteById(storeId);
    await this.invalidateCaches(storeId);

    return { message: 'Store item deleted successfully' };
  }

  async hasActiveLinkedByGameDataId(gameDataId: string): Promise<boolean> {
    return this.storeRepo.existsActiveByGameDataId(gameDataId.trim());
  }

  async isLinkedByGameDataId(gameDataId: string): Promise<boolean> {
    return this.storeRepo.existsByGameDataId(gameDataId.trim());
  }

  private async validateGameDataId(gameDataId: string): Promise<void> {
    const id = gameDataId.trim();
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game data id!');
    }

    const gameData = await this.gameDataService.findById(id);

    if (!gameData.data.assetData.isActive) {
      throw new BadRequestException('Game data is not active!');
    }

    if (gameData.data.source !== GameDataSource.STORE_SYSTEM) {
      throw new BadRequestException('Game data is not from store system!');
    }
  }

  private async toFullDocument(
    store: MongoEntity<Store>,
  ): Promise<StoreFullDoc> {
    const gameData = await this.gameDataService.findById(
      String(store.gameDataId),
    );

    return {
      id: String(store._id),
      gameDataId: String(store.gameDataId),
      assetName: gameData.data.assetData.assetName.en,
      assetType: gameData.data.assetData.assetType,
      assetId: gameData.data.assetData.assetId,
      assetData: {
        id: gameData.data.assetData.id,
        assetName: gameData.data.assetData.assetName.en,
        assetType: gameData.data.assetData.assetType,
        currencyType: gameData.data.assetData.currencyType,
        assetId: gameData.data.assetData.assetId,
        rarity: gameData.data.assetData.rarity,
        description: gameData.data.assetData.description?.en ?? null,
        isActive: gameData.data.assetData.isActive,
        createdAt: gameData.data.assetData.createdAt,
        updatedAt: gameData.data.assetData.updatedAt,
      },
      rcPrice: store.rcPrice,
      rgPrice: store.rgPrice,
      isFree: store.isFree,
      isLimited: store.isLimited,
      discountPercent: store.discountPercent,
      sortOrder: store.sortOrder,
      isActive: store.isActive,
      createdAt: store.createdAt,
      updatedAt: store.updatedAt,
    };
  }

  private toListDocument(
    store: MongoEntity<Store> & {
      assetName?: string;
      assetType?: string;
      assetId?: number;
    },
  ): StoreDoc {
    return {
      id: String(store._id),
      gameDataId: String(store.gameDataId),
      assetName: store.assetName ?? '-',
      assetType: store.assetType ?? '-',
      assetId: store.assetId ?? 0,
      rcPrice: store.rcPrice,
      rgPrice: store.rgPrice,
      isFree: store.isFree,
      isLimited: store.isLimited,
      discountPercent: store.discountPercent,
      sortOrder: store.sortOrder,
      isActive: store.isActive,
      createdAt: store.createdAt,
      updatedAt: store.updatedAt,
    };
  }

  private async invalidateListCaches(): Promise<void> {
    await Promise.all([
      this.redisService.delPattern('store:list:*'),
      this.redisService.delPattern('store:list:all:*'),
    ]);
  }

  private async invalidateCaches(id: string): Promise<void> {
    await Promise.all([
      this.redisService.del(`store:${id}`),
      this.invalidateListCaches(),
    ]);
  }
}
