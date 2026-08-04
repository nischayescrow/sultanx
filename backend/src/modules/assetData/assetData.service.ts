import { forwardRef, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AssetDataResDoc } from './types/assetData.type';
import { RedisService } from '../redis/redis.service';
import { localizeFields } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { AssetDataRepository } from './repositories/assetData.repository';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { AssetData, AssetType } from './schemas/assetData.schema';

export type AssetRef = {
  assetType: AssetType;
  assetId: number;
};

const CATALOG_TTL_SECONDS = 24 * 60 * 60;
const LOCALIZE_FIELDS = ['assetName', 'description'] as const;

/** Stable map key for a catalog ref: `badge:5`. */
export function assetRefKey(
  assetType: AssetType,
  assetId: number,
): string {
  return `${assetType}:${assetId}`;
}

@Injectable()
export class AssetDataService {
  /**
   * Full original Mongo catalog docs, keyed by `type:assetId`.
   * Catalog has no runtime writers; cleared via clearCatalogCaches().
   */
  private readonly catalogMemo = new Map<string, MongoEntity<AssetData>>();

  constructor(
    private readonly assetDataRepo: AssetDataRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  private redisTypeKey(assetType: AssetType, assetId: number): string {
    return `assetData:type:${assetType}:${assetId}`;
  }

  private localizeDoc(
    doc: MongoEntity<AssetData>,
    lang: Language,
  ): AssetDataResDoc {
    return localizeFields(doc, [...LOCALIZE_FIELDS], lang);
  }

  private remember(doc: MongoEntity<AssetData>) {
    if (doc?.assetType === undefined || doc?.assetId === undefined) return;

    const key = assetRefKey(doc.assetType, doc.assetId);
    this.catalogMemo.set(key, doc);
  }

  private async cacheFullDocs(docs: MongoEntity<AssetData>[]) {
    if (!docs.length) return;

    for (const doc of docs) {
      this.remember(doc);
    }

    await this.redisService.setMany(
      docs.map((doc) => ({
        key: this.redisTypeKey(doc.assetType, doc.assetId),
        data: doc,
        ttl: CATALOG_TTL_SECONDS,
      })),
    );

    // Keep legacy ObjectId keys warm for callers that still load by _id.
    await this.redisService.setMany(
      docs
        .filter((doc) => doc._id)
        .map((doc) => ({
          key: `assetData:${String(doc._id)}`,
          data: doc,
          ttl: CATALOG_TTL_SECONDS,
        })),
    );
  }

  /**
   * Batch-load full original catalog docs (not language-specific).
   * Order of resolution: process memo → Redis MGET → Mongo `$in` per type.
   */
  async fetchFullDocs(
    refs: AssetRef[],
  ): Promise<Map<string, MongoEntity<AssetData>>> {
    const result = new Map<string, MongoEntity<AssetData>>();
    if (!refs.length) return result;

    const unique = new Map<string, AssetRef>();
    for (const ref of refs) {
      if (ref.assetId === undefined || ref.assetId === null) continue;
      unique.set(assetRefKey(ref.assetType, ref.assetId), ref);
    }

    const missingAfterMemo: AssetRef[] = [];

    for (const [key, ref] of unique) {
      const memoized = this.catalogMemo.get(key);
      if (memoized) {
        result.set(key, memoized);
      } else {
        missingAfterMemo.push(ref);
      }
    }

    if (!missingAfterMemo.length) return result;

    const redisKeys = missingAfterMemo.map((ref) =>
      this.redisTypeKey(ref.assetType, ref.assetId),
    );
    const cached = await this.redisService.mget(redisKeys);
    const missingAfterRedis: AssetRef[] = [];

    missingAfterMemo.forEach((ref, index) => {
      const raw = cached[index];
      const key = assetRefKey(ref.assetType, ref.assetId);

      if (!raw) {
        missingAfterRedis.push(ref);
        return;
      }

      try {
        const doc: MongoEntity<AssetData> = JSON.parse(raw);
        this.remember(doc);
        result.set(key, doc);
      } catch {
        missingAfterRedis.push(ref);
      }
    });

    if (!missingAfterRedis.length) return result;

    const byType = new Map<AssetType, number[]>();
    for (const ref of missingAfterRedis) {
      const ids = byType.get(ref.assetType) ?? [];
      ids.push(ref.assetId);
      byType.set(ref.assetType, ids);
    }

    const loaded: MongoEntity<AssetData>[] = [];

    await Promise.all(
      [...byType.entries()].map(async ([assetType, assetIds]) => {
        const docs = await this.assetDataRepo.findByTypeAndIds(
          assetType,
          assetIds,
        );
        loaded.push(...docs);
      }),
    );

    await this.cacheFullDocs(loaded);

    for (const doc of loaded) {
      result.set(assetRefKey(doc.assetType, doc.assetId), doc);
    }

    return result;
  }

  /**
   * Batch fetch + localize for response assembly.
   * Catalog cache always stores the original Mongo doc; language is applied here.
   */
  async fetchAssets(
    refs: AssetRef[],
    lang: Language = Language.ENGLISH,
  ): Promise<Map<string, AssetDataResDoc>> {
    const fullDocs = await this.fetchFullDocs(refs);
    const localized = new Map<string, AssetDataResDoc>();

    for (const [key, doc] of fullDocs) {
      localized.set(key, this.localizeDoc(doc, lang));
    }

    return localized;
  }

  /**
   * True when `assetId` may be equipped on `parentAssetId`.
   * Assets with no declared parent are unrestricted.
   */
  async isCompatible(
    assetType: AssetType,
    assetId: number,
    parentAssetId: number,
  ): Promise<boolean> {
    const docs = await this.fetchFullDocs([{ assetType, assetId }]);
    const doc = docs.get(assetRefKey(assetType, assetId));
    const required = doc?.metaData?.parentAssetId;

    return required === undefined || required === null
      ? true
      : required === parentAssetId;
  }

  /** Drop process memo + Redis catalog entries (seeder / migration). */
  async clearCatalogCaches() {
    this.catalogMemo.clear();

    await Promise.all([
      this.redisService.delPattern('assetData:type:*'),
      // legacy / by-id / lang-localized keys
      this.redisService.delPattern('assetData:names:*'),
      this.redisService.delPattern('assetData:compat:*'),
    ]);
  }

  /** @deprecated Use clearCatalogCaches — kept for existing seed/migration call sites. */
  async clearIndexCaches() {
    return this.clearCatalogCaches();
  }

  async findById(
    id: string,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<{ data: AssetDataResDoc }> {
    try {
      const findDoc = await this.findByIdFullDoc(id, projection);
      return { data: this.localizeDoc(findDoc, lang) };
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
      if (projection) {
        const findDoc = await this.assetDataRepo.findByTypeAndId(
          assetType,
          assetId,
          projection,
        );
        return this.localizeDoc(findDoc, lang);
      }

      const docs = await this.fetchFullDocs([{ assetType, assetId }]);
      const findDoc = docs.get(assetRefKey(assetType, assetId));

      if (!findDoc) {
        throw new NotFoundException('Asset data do not found!');
      }

      return this.localizeDoc(findDoc, lang);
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
        const getDataFromRedis = await this.redisService.get(`assetData:${id}`);

        if (getDataFromRedis) {
          const data: MongoEntity<AssetData> = JSON.parse(getDataFromRedis);
          this.remember(data);
          return data;
        }
      }

      const findDoc = await this.assetDataRepo.findById(id, projection);

      if (!projection) {
        await this.cacheFullDocs([findDoc]);
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
