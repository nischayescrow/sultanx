import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { AssetDataResDoc } from './types/assetData.type';
import { RedisService } from '../redis/redis.service';
import { localizeFields } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { AssetDataRepository } from './repositories/assetData.repository';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { AssetData, AssetType } from './schemas/assetData.schema';

export type AssetNameIndex = Record<number, string>;
export type AssetCompatIndex = Record<number, number>;

@Injectable()
export class AssetDataService {
  /**
   * Catalog has no runtime writers, so indexes are memoized per process and
   * only dropped by the seeder/migration through clearIndexCaches().
   */
  private readonly nameIndexMemo = new Map<string, AssetNameIndex>();
  private readonly compatIndexMemo = new Map<string, AssetCompatIndex>();

  constructor(
    private readonly assetDataRepo: AssetDataRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  /** assetId -> localized asset name, for one asset type. */
  async getNameIndex(
    assetType: AssetType,
    lang: Language = Language.ENGLISH,
  ): Promise<AssetNameIndex> {
    const memoKey = `${assetType}:${lang}`;
    const memoized = this.nameIndexMemo.get(memoKey);
    if (memoized) return memoized;

    const cacheKey = `assetData:names:${assetType}:lang:${lang}`;
    const cached = await this.redisService.get(cacheKey);

    if (cached) {
      const parsed: AssetNameIndex = JSON.parse(cached);
      this.nameIndexMemo.set(memoKey, parsed);
      return parsed;
    }

    const docs = await this.assetDataRepo.findAllByType(assetType, {
      assetId: 1,
      assetName: 1,
    });

    const index: AssetNameIndex = {};
    for (const doc of docs) {
      index[doc.assetId] = localizeFields<{ assetName: string }>(
        doc,
        ['assetName'],
        lang,
      ).assetName;
    }

    this.nameIndexMemo.set(memoKey, index);
    await this.redisService.set(cacheKey, index, 24 * 60 * 60);

    return index;
  }

  /**
   * assetId -> parent car assetId, for types that only fit one car
   * (currently car_skin). Used to validate equips without copying catalog
   * metadata into player inventories.
   */
  async getCompatIndex(assetType: AssetType): Promise<AssetCompatIndex> {
    const memoized = this.compatIndexMemo.get(assetType);
    if (memoized) return memoized;

    const cacheKey = `assetData:compat:${assetType}`;
    const cached = await this.redisService.get(cacheKey);

    if (cached) {
      const parsed: AssetCompatIndex = JSON.parse(cached);
      this.compatIndexMemo.set(assetType, parsed);
      return parsed;
    }

    const docs = await this.assetDataRepo.findAllByType(assetType, {
      assetId: 1,
      metaData: 1,
    });

    const index: AssetCompatIndex = {};
    for (const doc of docs) {
      const parentAssetId = doc.metaData?.parentAssetId;
      if (parentAssetId !== undefined && parentAssetId !== null) {
        index[doc.assetId] = parentAssetId;
      }
    }

    this.compatIndexMemo.set(assetType, index);
    await this.redisService.set(cacheKey, index, 24 * 60 * 60);

    return index;
  }

  /**
   * True when `assetId` may be equipped on `parentAssetId`. Assets with no
   * declared parent are unrestricted.
   */
  async isCompatible(
    assetType: AssetType,
    assetId: number,
    parentAssetId: number,
  ): Promise<boolean> {
    const index = await this.getCompatIndex(assetType);
    const required = index[assetId];

    return required === undefined ? true : required === parentAssetId;
  }

  async clearIndexCaches() {
    this.nameIndexMemo.clear();
    this.compatIndexMemo.clear();

    await Promise.all([
      this.redisService.delPattern('assetData:names:*'),
      this.redisService.delPattern('assetData:compat:*'),
    ]);
  }

  async findById(
    id: string,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<{ data: AssetDataResDoc }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `assetData:${id}:lang:${lang}`,
        );

        if (getDataFromRedis) {
          const data: AssetDataResDoc = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findDoc = await this.assetDataRepo.findById(id, projection);

      const data: AssetDataResDoc = localizeFields(
        findDoc,
        ['assetName', 'description'],
        lang,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`assetData:${id}:lang:${lang}`, data);
      }

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByTypeAndId(
    assetType: AssetType,
    assetId: number,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<AssetDataResDoc> {
    try {
      const findDoc = await this.assetDataRepo.findByTypeAndId(
        assetType,
        assetId,
        projection,
      );

      const data: AssetDataResDoc = localizeFields(
        findDoc,
        ['assetName', 'description'],
        lang,
      );

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByIdFullDoc(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(`assetData:${id}`);

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<AssetData> = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findDoc = await this.assetDataRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`assetData:${id}`, findDoc);
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
