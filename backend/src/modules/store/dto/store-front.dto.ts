import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

/** Permanent catalog item id (PREFIX-###, STK-S##). */
export const ITEM_CODE = /^[A-Z]{3}-(\d{3}|S\d{2}|M\d{2})$/;
/** Client idempotency key (one per purchase attempt; a retry reuses it). */
export const PURCHASE_KEY = /^[A-Za-z0-9:_.-]{8,100}$/;

/** `POST /store/quote` (STO-11): the server price for one item and currency. */
export class StoreQuoteDto {
  @IsString()
  @Matches(ITEM_CODE)
  itemCode: string;

  @IsIn(['RC', 'RG'])
  currency: 'RC' | 'RG';
}

/**
 * `POST /store/purchase`: the client sends the item, the currency and its
 * idempotency key (and the quote it confirmed) — never a price or total.
 */
export class StorePurchaseDto extends StoreQuoteDto {
  @IsString()
  @Matches(PURCHASE_KEY)
  idempotencyKey: string;

  @IsOptional()
  @IsUUID()
  quoteId?: string;
}

/** List filters (Catalog, Souk Catalog, Stickers, Archive). */
export class StoreListQueryDto {
  @IsOptional()
  @IsIn([
    'top',
    'price_desc',
    'price_asc',
    'rarity_desc',
    'rarity_asc',
    'wanted',
  ])
  sort?: string;

  /** Comma list: common,rare,epic,legendary,royal. */
  @IsOptional()
  @Matches(
    /^(common|rare|epic|legendary|royal)(,(common|rare|epic|legendary|royal))*$/,
  )
  rarity?: string;

  @IsOptional()
  @IsIn(['RC', 'RG'])
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  q?: string;

  /** Archive tab: resting cars (Showroom) or items (Souk). */
  @IsOptional()
  @IsIn(['cars', 'items'])
  space?: string;

  /** Souk Catalog side list type (asset type). */
  @IsOptional()
  @Matches(/^[a-z_]{2,30}$/)
  type?: string;
}

/** `GET /store/item/:code?surface=` (EV-013 surface). */
export class StoreDetailQueryDto {
  @IsOptional()
  @IsIn([
    'front',
    'drop',
    'pedestal',
    'featured',
    'catalog',
    'souk',
    'souk_catalog',
    'stickers',
    'archive',
    'earned',
    'wishlist',
    'redrop',
    'deeplink',
  ])
  surface?: string;
}

/** `POST /store/admin/archive` (Friday retro: rest approved items). */
export class StoreRestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @Matches(ITEM_CODE, { each: true })
  items: string[];
}
