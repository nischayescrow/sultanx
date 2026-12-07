import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { AssetDataResDoc } from './types/assetData.type';
import { RedisService } from '../redis/redis.service';
import { localizeFields } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { AssetDataRepository } from './repositories/assetData.repository';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { AssetData, AssetType } from './schemas/assetData.schema';
import { Types } from 'mongoose';
import {
  catalogItem,
  catalogItemByRef,
  catalogMetaData,
  type CatalogItem,
  virtualAssetRow,
  virtualRowByRef,
} from '../catalog/catalog.data';

export type AssetRef = {
  assetType: AssetType;
  assetId: number;
};

const LOCALIZE_FIELDS = ['assetName', 'description'] as const;

/** Stable map key for a catalog ref: `character:5`. */
export function assetRefKey(assetType: AssetType, assetId: number): string {
  return `${assetType}:${assetId}`;
}

@Injectable()
export class AssetDataService {
  private readonly logger = new Logger(AssetDataService.name);

  constructor(
    private readonly assetDataRepo: AssetDataRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  /** Redis key for catalog lookup by type + numeric asset id. */
  private redisTypeKey(assetType: AssetType, assetId: number): string {
    return `assetData:type:${assetType}:${assetId}`;
  }

  /** Applies the user's language to name/description fields on a catalog doc. */
  private localizeDoc(
    doc: MongoEntity<AssetData>,
    lang: Language,
  ): AssetDataResDoc {
    return localizeFields(doc, [...LOCALIZE_FIELDS], lang);
  }

  /** Write-through Redis for both Mongo id and type+assetId catalog keys. */
  private async cacheFullDocs(docs: MongoEntity<AssetData>[]) {
    if (!docs.length) return;

    await Promise.all([
      this.redisService.setMany(
        docs.map((doc) => ({
          key: this.redisTypeKey(doc.assetType, doc.assetId),
          data: doc,
        })),
      ),
      this.redisService.setMany(
        docs
          .filter((doc) => doc._id)
          .map((doc) => ({
            key: `assetData:${String(doc._id)}`,
            data: doc,
          })),
      ),
    ]);
  }

  /**
   * Batch-load full original catalog docs (not language-specific).
   * Order of resolution: Redis MGET → Mongo `$in` per type → write-through Redis.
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

    if (!unique.size) return result;

    const uniqueRefs = [...unique.values()];
    const redisKeys = uniqueRefs.map((ref) =>
      this.redisTypeKey(ref.assetType, ref.assetId),
    );
    const cached = await this.redisService.mget(redisKeys);
    const missingAfterRedis: AssetRef[] = [];

    uniqueRefs.forEach((ref, index) => {
      const raw = cached[index];
      const key = assetRefKey(ref.assetType, ref.assetId);

      if (!raw) {
        missingAfterRedis.push(ref);
        return;
      }

      try {
        const doc: MongoEntity<AssetData> = JSON.parse(raw);
        result.set(key, doc);
      } catch {
        missingAfterRedis.push(ref);
      }
    });

    if (!missingAfterRedis.length) return this.withCatalog(uniqueRefs, result);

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

    return this.withCatalog(uniqueRefs, result);
  }

  /**
   * M15: rows the database does not have yet come from the item master
   * (catalog.items.json), and legacy rows the M15 migration has not tagged
   * yet get their catalog fields (item id, flags). Database values win, except
   * the English name / description of rows the M15 migration inserted: those
   * follow the catalog (e.g. STK-S07…S12 renamed 2026-11-18).
   */
  private withCatalog(
    refs: AssetRef[],
    result: Map<string, MongoEntity<AssetData>>,
  ): Map<string, MongoEntity<AssetData>> {
    for (const ref of refs) {
      const key = assetRefKey(ref.assetType, ref.assetId);
      const doc = result.get(key);
      if (!doc) {
        const row = virtualRowByRef(ref.assetType, ref.assetId);
        if (row) result.set(key, row);
        continue;
      }
      if (doc.metaData?.itemCode) {
        // Set by migration 20261116130000-m15Catalog (not a schema field).
        const inserted = (doc.metaData as { m15Inserted?: boolean })
          .m15Inserted;
        const own = inserted ? catalogItem(doc.metaData.itemCode) : undefined;
        if (own) {
          result.set(key, {
            ...doc,
            assetName: { ...doc.assetName, en: own.name },
            description: { ...doc.description, en: own.description },
          } as MongoEntity<AssetData>);
        }
        continue;
      }
      const item = catalogItemByRef(ref.assetType, ref.assetId);
      if (!item?.legacy) continue;
      result.set(key, {
        ...doc,
        metaData: { ...catalogMetaData(item), ...(doc.metaData ?? {}) },
      });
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
   * Batch-load full docs by Mongo `_id`: Redis MGET `assetData:{id}` →
   * Mongo `$in` for misses → write-through both id and type keys.
   */
  async fetchFullDocsByMongoIds(
    ids: string[],
  ): Promise<Map<string, MongoEntity<AssetData>>> {
    const result = new Map<string, MongoEntity<AssetData>>();
    const uniqueIds = [
      ...new Set(ids.filter((id) => !!id && Types.ObjectId.isValid(id))),
    ];
    if (!uniqueIds.length) return result;

    const redisKeys = uniqueIds.map((id) => `assetData:${id}`);
    const cached = await this.redisService.mget(redisKeys);
    const missingIds: string[] = [];

    uniqueIds.forEach((id, index) => {
      const raw = cached[index];
      if (!raw) {
        missingIds.push(id);
        return;
      }
      try {
        result.set(id, JSON.parse(raw) as MongoEntity<AssetData>);
      } catch {
        missingIds.push(id);
      }
    });

    if (!missingIds.length) return result;

    const loaded = await this.assetDataRepo.findByIds(missingIds);
    await this.cacheFullDocs(loaded);

    for (const doc of loaded) {
      result.set(String(doc._id), doc);
    }

    return result;
  }

  /**
   * Batch fetch + localize by AssetData Mongo `_id` (e.g. GameData.assetRefId).
   */
  async fetchAssetsByMongoIds(
    ids: string[],
    lang: Language = Language.ENGLISH,
  ): Promise<Map<string, AssetDataResDoc>> {
    const fullDocs = await this.fetchFullDocsByMongoIds(ids);
    const localized = new Map<string, AssetDataResDoc>();

    for (const [id, doc] of fullDocs) {
      localized.set(id, this.localizeDoc(doc, lang));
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

  /**
   * Default skin for a car_model from catalog metaData.defaultSkinAssetId.
   * Returns undefined when the car has no declared default skin.
   */
  // async getDefaultSkinAssetId(carAssetId: number): Promise<number | undefined> {
  //   const docs = await this.fetchFullDocs([
  //     { assetType: AssetType.CAR_MODEL, assetId: carAssetId },
  //   ]);
  //   const skinId = docs.get(assetRefKey(AssetType.CAR_MODEL, carAssetId))
  //     ?.metaData?.defaultSkinAssetId;

  //   return skinId === undefined || skinId === null ? undefined : skinId;
  // }

  /**
   * Parent car (or other parent asset) from catalog metaData.parentAssetId.
   * Returns undefined when the asset has no declared parent.
   */
  async getParentAssetId(
    assetType: AssetType,
    assetId: number,
  ): Promise<number | undefined> {
    const docs = await this.fetchFullDocs([{ assetType, assetId }]);
    const parent = docs.get(assetRefKey(assetType, assetId))?.metaData
      ?.parentAssetId;

    return parent === undefined || parent === null ? undefined : parent;
  }

  /** Single AssetData fetch with localization for client responses. */
  async findById(
    id: string,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<{ data: AssetDataResDoc }> {
    try {
      const findDoc = await this.findByIdFullDoc(id, projection);
      return { data: this.localizeDoc(findDoc, lang) };
    } catch (error) {
      this.logger.error(`findById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /** Raw catalog document by Mongo id (Redis-backed, no localization). */
  async findByIdFullDoc(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    try {
      if (!projection && id && Types.ObjectId.isValid(id)) {
        const getDataFromRedis = await this.redisService.get(`assetData:${id}`);

        if (getDataFromRedis) {
          return JSON.parse(getDataFromRedis) as MongoEntity<AssetData>;
        }
      }

      const findDoc = await this.assetDataRepo.findById(id, projection);

      if (!projection) {
        await this.cacheFullDocs([findDoc]);
      }

      return findDoc;
    } catch (error) {
      this.logger.error(`findByIdFullDoc failed id=${id}: ${error}`);
      throw error;
    }
  }

  /** Lists all catalog rows of a given asset type. */
  async findByType(
    assetType: AssetType,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>[]> {
    return await this.assetDataRepo.findByType(assetType, projection);
  }

  /**
   * Active catalog rows by GDD item id (`metaData.itemCode`). An id with no
   * database row yet is served from the M15 item master (same fixed asset
   * id); an id whose row is inactive stays absent. Unknown ids are absent.
   */
  async findActiveByItemCodes(
    itemCodes: readonly string[],
  ): Promise<MongoEntity<AssetData>[]> {
    const codes = [...new Set(itemCodes)];
    if (!codes.length) return [];
    const rows = await this.assetDataRepo.findByItemCodes(codes);
    const inDb = new Set(rows.map((row) => row.metaData?.itemCode));
    const out = rows.filter((row) => row.isActive);
    const items = codes
      .filter((code) => !inDb.has(code))
      .map((code) => catalogItem(code))
      .filter((item) => item?.type && item.assetId !== null);
    if (!items.length) return out;

    // A legacy row the migration has not tagged yet keeps its database data.
    const refs = items.map((item) => ({
      assetType: item!.type!,
      assetId: item!.assetId!,
    }));
    const docs = await this.fetchFullDocs(refs);
    for (const item of items) {
      const doc = docs.get(assetRefKey(item!.type!, item!.assetId!));
      if (doc?.isActive === false) continue;
      const row = doc ?? virtualAssetRow(item!);
      if (row) out.push(row);
    }
    return out;
  }

  /**
   * M26c · keeps the `assetData` mirror row of a catalog item in step with an
   * ADM-15 edit (name, description, rarity, prices, flags), or adds the row of
   * an item added in ADM-15b, then drops its Redis copies. Ownership is never
   * touched: owned items keep their row and stay active (never taken back).
   * Refuses a type + asset id held by another item (409 via the caller).
   */
  async syncCatalogMirror(
    item: CatalogItem,
  ): Promise<'updated' | 'inserted' | 'skipped'> {
    if (!item.type || item.assetId === null || item.assetId === undefined) {
      return 'skipped';
    }
    const existing = await this.assetDataRepo.findOneByRef(
      item.type,
      item.assetId,
    );
    const holder = existing?.metaData?.itemCode;
    if (existing && holder && holder !== item.code) {
      throw new Error(
        `assetData ${item.type}:${item.assetId} belongs to ${holder}, not ${item.code}`,
      );
    }
    const meta = catalogMetaData(item);
    let id: string;
    let result: 'updated' | 'inserted';
    if (existing) {
      const set: Record<string, unknown> = {
        'assetName.en': item.name,
        'description.en': item.description,
      };
      const unset: string[] = [];
      if (item.rarity) set.rarity = item.rarity;
      for (const [key, value] of Object.entries(meta)) {
        set[`metaData.${key}`] = value;
      }
      for (const key of MIRROR_OPTIONAL_META) {
        if (!(key in meta)) unset.push(`metaData.${key}`);
      }
      await this.assetDataRepo.updateMirror(existing._id, set, unset);
      id = String(existing._id);
      result = 'updated';
    } else {
      id = await this.assetDataRepo.insertMirror({
        assetName: { en: item.name, ar: null },
        assetType: item.type,
        assetId: item.assetId,
        description: { en: item.description, ar: null },
        rarity: item.rarity ?? undefined,
        metaData: meta,
        isActive: true,
      } as unknown as Partial<AssetData>);
      result = 'inserted';
    }
    await Promise.all([
      this.redisService.del(this.redisTypeKey(item.type, item.assetId)),
      this.redisService.del(`assetData:${id}`),
    ]);
    return result;
  }

  /** M26c: the item id that holds a type + asset id in the database, if any. */
  async refHolder(
    assetType: AssetType,
    assetId: number,
  ): Promise<{ exists: boolean; itemCode: string | null }> {
    const row = await this.assetDataRepo.findOneByRef(assetType, assetId);
    return { exists: !!row, itemCode: row?.metaData?.itemCode ?? null };
  }
}

/** Catalog meta fields that go away when the item no longer has them (M26c mirror). */
const MIRROR_OPTIONAL_META = [
  'priceRc',
  'priceRg',
  'limited',
  'hidden',
  'neverSold',
  'earnedEdition',
  'placeholder',
] as const;
