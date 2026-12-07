import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PRICE_VERSION } from '../front/price-version';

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

  /**
   * BF12 · STO-11b: the card's `priceVersionRc` / `priceVersionRg` the player
   * saw (never a price). A different price now → 409 `PRICE_CHANGED`.
   */
  @IsOptional()
  @IsString()
  @Matches(PRICE_VERSION)
  priceVersion?: string;
}

/**
 * `POST /store/purchase`: the client sends the item, the currency and its
 * idempotency key (and the quote and price version it confirmed) — never a
 * price or total.
 */
export class StorePurchaseDto extends StoreQuoteDto {
  @IsString()
  @Matches(PURCHASE_KEY)
  idempotencyKey: string;

  @IsOptional()
  @IsUUID()
  quoteId?: string;
}

/** Store car id (CAR-###). */
export const CAR_CODE = /^CAR-\d{3}$/;

/**
 * G07 `POST /store/rentals` (STO-07): the car, the term and the client's
 * idempotency key — never a price (Rental Prices are the server's).
 */
export class StoreRentDto {
  @IsString()
  @Matches(CAR_CODE)
  carCode: string;

  @IsInt()
  @IsIn([1, 3, 7])
  days: number;

  @IsString()
  @Matches(PURCHASE_KEY)
  idempotencyKey: string;
}

/** G07 `POST /store/test-drives` (STO-06): open a Test Drive of a car. */
export class StoreTestDriveStartDto {
  @IsString()
  @Matches(CAR_CODE)
  carCode: string;
}

/**
 * G07 Test Drive report: seconds driven since the last report (the server
 * clamps it to the wall-clock time between reports and to the budget left).
 */
export class StoreTestDriveBeatDto {
  @IsInt()
  @Min(0)
  @Max(3600)
  drivenS: number;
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

/** ADM-12 (M26): `GET /store/admin/deal-check`, one proposed deal row. */
export class StoreDealCheckQueryDto {
  @IsString()
  @Matches(/^(CAR-\d{3}|[A-Z]{3}-(\d{3}|S\d{2}|M\d{2}))$/)
  item: string;

  @IsIn(['daily_deal', 'seasonal_sale'])
  instrument: 'daily_deal' | 'seasonal_sale';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  pct: number;

  /** Daily Deal: Riyadh day. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  day?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  startsAt?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  endsAt?: string;

  @IsOptional()
  @Matches(/^SAL-\d{2}$/)
  sale?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  others?: number;
}
