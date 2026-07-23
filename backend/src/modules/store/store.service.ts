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
import {
  StoreComboAssetInfo,
  StoreListItemType,
} from './types/store.type';
import { GameSettingService } from '../game-setting/game-setting.service';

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

  async findActive(): Promise<{ data: MongoEntity<Store>[] }> {
    try {
      const cached = await this.redisService.get('store:list:active');
      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const docs = await this.storeRepo.findActive();
      await this.redisService.set('store:list:active', docs);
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

  private async mapStoreWithAssets(
    store: MongoEntity<Store>,
    lang: Language,
  ): Promise<StoreListItemType> {
    const { gameData, assetData } =
      await this.gameDataService.getGameAndAssetData(
        String(store.gameDataId),
        lang,
        undefined,
        undefined,
        true,
      );

    let includedAssets: StoreComboAssetInfo[] | undefined;

    if (gameData.comboItems?.length) {
      includedAssets = await Promise.all(
        gameData.comboItems.map(async (item) => {
          if (!item.assetRefId) {
            throw new BadRequestException(
              `Store combo item is missing assetRefId`,
            );
          }

          const asset = await this.assetDataService.findById(
            String(item.assetRefId),
            lang,
          );
          return {
            assetRefId: String(item.assetRefId),
            quantity: item.quantity,
            assetName: asset.data.assetName,
            assetType: asset.data.assetType,
            assetId: asset.data.assetId,
            rarity: asset.data.rarity,
          };
        }),
      );
    }

    return {
      store,
      gameData,
      assetData,
      includedAssets,
    };
  }

  async findByIdWithAssets(
    id: string,
    userId?: string,
  ): Promise<{ data: StoreListItemType }> {
    try {
      const lang = await this.resolveLang(userId);
      const { data: store } = await this.findById(id);
      const mapped = await this.mapStoreWithAssets(store, lang);
      return { data: mapped };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findActiveWithAssets(
    userId?: string,
  ): Promise<{ data: StoreListItemType[] }> {
    try {
      const lang = await this.resolveLang(userId);
      const { data: stores } = await this.findActive();
      const data = await Promise.all(
        stores.map((store) => this.mapStoreWithAssets(store, lang)),
      );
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
