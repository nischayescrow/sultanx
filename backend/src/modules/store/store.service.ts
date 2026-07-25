import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { StoreRepository } from './repositories/store.repository';
import { RedisService } from '../redis/redis.service';
import { GameDataService } from '../gameData/gameData.service';
import { AssetDataService } from '../assetData/assetData.service';
import { CreateStoreDto, UpdateStoreDto } from './dto/store.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Store } from './schemas/store.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { StoreComboAssetInfo, StoreListItemType } from './types/store.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { AssetType } from '../assetData/schemas/assetData.schema';

@Injectable()
export class StoreService {
  constructor(
    private readonly storeRepo: StoreRepository,
    private readonly gameDataService: GameDataService,
    private readonly assetDataService: AssetDataService,
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  private async invalidateListCaches() {
    await Promise.all([
      this.redisService.del('store:list:active'),
      this.redisService.delPattern('store:list:all:*'),
    ]);
  }

  private async invalidateCache(id: string) {
    await Promise.all([
      this.redisService.del(`store:${id}`),
      this.invalidateListCaches(),
    ]);
  }

  private async resolveLang(userId?: string): Promise<Language> {
    if (!userId) return Language.ENGLISH;
    return this.gameSettingService.getUserLang(userId);
  }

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

  async findActive(
    assetType: AssetType,
    lang: Language = Language.ENGLISH,
  ): Promise<{ data: StoreListItemType[] }> {
    try {
      const cached = await this.redisService.get(`store:list:${assetType}`);
      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const docs = await this.storeRepo.findActive(assetType, lang);
      await this.redisService.set(`store:list:${assetType}`, docs);
      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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

  async create(createStoreDto: CreateStoreDto) {
    try {
      await this.gameDataService.findById(createStoreDto.gameDataId);

      const created = await this.storeRepo.create(createStoreDto);
      await this.invalidateListCaches();
      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateStoreDto: UpdateStoreDto) {
    try {
      const payload = removeUndefined<UpdateStoreDto>(updateStoreDto);

      if (payload.gameDataId) {
        await this.gameDataService.findById(payload.gameDataId);
      }

      const updated = await this.storeRepo.update(id, payload);
      await this.invalidateCache(id);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const deleted = await this.storeRepo.delete(id);
      await this.invalidateCache(id);
      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
