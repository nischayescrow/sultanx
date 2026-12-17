import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { GameDataService } from '../game-data/game-data.service';
import { RedisService } from '../redis/redis.service';
import { StoreRepository } from './repositories/store.repository';
import { Store } from './schemas/store.schema';
import {
  StoreDoc,
  StoreFindAllResType,
  StoreFullDoc,
} from './types/store.type';
import { MongoEntity } from '../../types/common.type';

/** What the admin answers to a create, update or delete on the old Store list (ADM-15). */
export const STORE_READ_ONLY_TEXT =
  'The old Store list is read-only. Manage prices and items in the Item catalog (ADM-15).';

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

  /**
   * BF68 item 18 (AI-020, AI-021): the old Store list is read-only. A price
   * set here went live with no approval and the game's Store reads the item
   * catalog, so create, update and delete are refused. The rows stay (Car
   * Grab and Game Data still point at them) and so do the reads.
   */
  private refuseWrite(): never {
    throw new BadRequestException(STORE_READ_ONLY_TEXT);
  }

  async create(): Promise<never> {
    return this.refuseWrite();
  }

  async updateById(_id: string): Promise<never> {
    return this.refuseWrite();
  }

  async deleteById(_id: string): Promise<never> {
    return this.refuseWrite();
  }

  async isLinkedByGameDataId(gameDataId: string): Promise<boolean> {
    return this.storeRepo.existsByGameDataId(gameDataId.trim());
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
}
