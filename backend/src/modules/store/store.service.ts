import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { StoreRepository } from './repositories/store.repository';
import { RedisService } from '../redis/redis.service';
import { GameDataService } from '../gameData/gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { StoreListItemType } from './types/store.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Store } from './schemas/store.schema';
import { CreateStoreDto, UpdateStoreDto } from './dto/store.dto';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class StoreService {
  constructor(
    private readonly storeRepo: StoreRepository,
    private readonly gameDataService: GameDataService,
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  /** Clears Redis keys for store list endpoints after catalog mutations. */
  // private async invalidateListCaches() {
  //   await Promise.all([
  //     this.redisService.del('store:list:active'),
  //     this.redisService.delPattern('store:list:all:*'),
  //   ]);
  // }

  /** Drops a single store item cache and refreshes list caches. */
  // private async invalidateCache(id: string) {
  //   await Promise.all([
  //     this.redisService.del(`store:${id}`),
  //     this.invalidateListCaches(),
  //   ]);
  // }

  /** Resolves the shopper's UI language for localized store listings. */
  private async resolveLang(userId?: string): Promise<Language> {
    if (!userId) return Language.ENGLISH;
    return this.gameSettingService.getUserLang(userId);
  }

  /** Loads one store row by id, using Redis when no projection is requested. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Store> }> {
    try {
      if (!projection) {
        const cached = await this.redisService.get(`store:${id}`);
        if (cached) {
          return { data: JSON.parse(cached) };
        }
      }

      const findDoc = await this.storeRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`store:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Returns active store items for an asset type, localized and sorted for the client. */
  async findActive(
    assetType: AssetType,
    lang: Language,
  ): Promise<{ data: StoreListItemType[] }> {
    try {
      const cached = await this.redisService.get(
        `store:list:${assetType}:${lang}`,
      );

      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const docs = await this.storeRepo.findActive(assetType, lang);

      await this.redisService.set(`store:list:${assetType}:${lang}`, docs);

      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Paginated admin-style listing of all store documents. */
  async findAll(
    limit = 10,
    page = 0,
  ): Promise<{ data: MongoEntity<Store>[]; total: number }> {
    try {
      const cacheKey = `store:list:all:${limit}:${page}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }

      const result = await this.storeRepo.findAll(limit, page);
      await this.redisService.set(cacheKey, result);
      return result;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Client store list: active items for `assetType` in the user's language. */
  async findActiveWithAssets(
    userId: string,
    assetType: AssetType,
  ): Promise<{ data: StoreListItemType[] }> {
    try {
      const lang = await this.resolveLang(userId);
      const { data } = await this.findActive(assetType, lang);
      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  // /** Creates a store entry after validating the linked GameData exists. */
  // async create(createStoreDto: CreateStoreDto) {
  //   try {
  //     await this.gameDataService.findById(createStoreDto.gameDataId);

  //     const created = await this.storeRepo.create(createStoreDto);
  //     await this.invalidateListCaches();
  //     return created;
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  // /** Updates a store item and refreshes its Redis cache. */
  // async updateById(id: string, updateStoreDto: UpdateStoreDto) {
  //   try {
  //     const payload = removeUndefined<UpdateStoreDto>(updateStoreDto);

  //     if (payload.gameDataId) {
  //       await this.gameDataService.findById(payload.gameDataId);
  //     }

  //     const updated = await this.storeRepo.update(id, payload);
  //     await this.invalidateCache(id);
  //     return updated;
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  // /** Removes a store item and invalidates related caches. */
  // async deleteById(id: string) {
  //   try {
  //     const deleted = await this.storeRepo.delete(id);
  //     await this.invalidateCache(id);
  //     return deleted;
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }
}
