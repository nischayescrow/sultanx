import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CATALOG,
  DEFAULT_PLATE_ASSET_ID,
  catalogItem,
  type CatalogItem,
} from './catalog.data';
import { isSellable } from './catalog.rules';

/** One catalog item as the client receives it (GET /catalog; M15 U1). */
export interface CatalogItemRes {
  itemCode: string;
  assetType: string | null;
  assetId: number | null;
  name: string;
  rarity: string | null;
  priceRc: number | null;
  priceRg: number | null;
  free: boolean;
  limited: boolean;
  hidden: boolean;
  neverSold: boolean;
  /** May be offered in the store (not owned-filtered: the store does that). */
  sellable: boolean;
  earnedEdition: boolean;
  source: string;
  carCode: string | null;
  kitSlot: string | null;
  modelCode: string | null;
  kit: string[] | null;
  release: string | null;
  placeholder: boolean;
  /** Photo packs: build photo asset ids in the pack, and photos still to make. */
  photos: number[] | null;
  photosToMake: number | null;
}

/**
 * M15 · P6.1 item master read API. Ownership is never here (inventory is);
 * the store front (M17) filters owned items per player.
 */
@Injectable()
export class CatalogService {
  private readonly items: CatalogItemRes[] = CATALOG.items.map((item) =>
    CatalogService.toRes(item),
  );

  static toRes(item: CatalogItem): CatalogItemRes {
    return {
      itemCode: item.code,
      assetType: item.type,
      assetId: item.assetId,
      name: item.name,
      rarity: item.rarity,
      priceRc: item.priceRc,
      priceRg: item.priceRg,
      free: item.free,
      limited: item.limited,
      hidden: item.hidden,
      neverSold: item.neverSold,
      sellable: isSellable(item),
      earnedEdition: item.earnedEdition,
      source: item.source,
      carCode: item.carCode,
      kitSlot: item.kitSlot,
      modelCode: item.modelCode,
      kit: item.kit ?? null,
      release: item.release,
      placeholder: item.placeholder,
      photos: item.photos ?? null,
      photosToMake: item.photos ? (item.photosToMake ?? 0) : null,
    };
  }

  /**
   * The catalog without hidden items (starter, VIP …) unless asked; filter by
   * asset type and / or source.
   */
  list(query: {
    assetType?: string;
    source?: string;
    includeHidden?: boolean;
  }): { data: CatalogItemRes[]; total: number; defaultPlate: object } {
    const data = this.items.filter(
      (item) =>
        (query.includeHidden || !item.hidden) &&
        (!query.assetType || item.assetType === query.assetType) &&
        (!query.source || item.source === query.source),
    );
    return {
      data,
      total: data.length,
      defaultPlate: {
        assetId: DEFAULT_PLATE_ASSET_ID,
        displayNumber: CATALOG.defaultPlate.displayNumber,
        countries: CATALOG.defaultPlate.countries,
      },
    };
  }

  findByCode(code: string): { data: CatalogItemRes } {
    const item = catalogItem(code);
    if (!item) throw new NotFoundException(`Unknown item id ${code}`);
    return { data: CatalogService.toRes(item) };
  }
}
