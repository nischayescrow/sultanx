import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

/** Garage equip slots (Garage #10–12, Equip Slots; M16). */
export const GARAGE_IDENTITY_SLOTS = [
  'character',
  'photo',
  'photoFrame',
  'nameFrame',
  'title',
] as const;

/** Per-car accessory slots (Car Instance & Kit #10). Decals use PUT decal. */
export const GARAGE_CAR_SLOTS = [
  'rims',
  'underglow',
  'exhaust',
  'trail',
  'plateDeco',
  'plate',
  'engine',
  'horn',
] as const;

export const GARAGE_SLOTS = [
  ...GARAGE_IDENTITY_SLOTS,
  'car',
  ...GARAGE_CAR_SLOTS,
  'decal',
] as const;

export type GarageIdentitySlot = (typeof GARAGE_IDENTITY_SLOTS)[number];
export type GarageCarSlot = (typeof GARAGE_CAR_SLOTS)[number];
export type GarageSlot = (typeof GARAGE_SLOTS)[number];

/** Decal zones (Decal System #1): Front · Side-Left · Side-Right · Back. */
export const DECAL_ZONES = ['front', 'sideL', 'sideR', 'back'] as const;
export type DecalZone = (typeof DECAL_ZONES)[number];

/**
 * `PATCH /inventory/user/equip`: one tap = equipped (no confirmation).
 * `assetId` null empties the Photo / Photo Frame or a per-car slot (stock
 * look; 0 also empties a per-car slot, the legacy car-config convention);
 * the Plate with 0 (or the default plate id) shows the shared default 4235.
 * `carSkinAssetId` = the car to change (default: the selected car).
 */
export class GarageEquipDto {
  @IsIn(GARAGE_SLOTS)
  slot: GarageSlot;

  /** The item; `null` empties the slot (asset id 0 is a real item, e.g. PFR-001). */
  @ValidateIf((o: GarageEquipDto) => o.assetId !== null)
  @IsInt()
  @Min(0)
  assetId: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  carSkinAssetId?: number;
}

/** `PATCH /inventory/user/equip-all-cars`: every owned car, no dialog. */
export class GarageEquipAllDto {
  @IsIn(GARAGE_SLOTS)
  slot: GarageSlot;

  /** `null` (or 0) empties the slot on every car. */
  @ValidateIf((o: GarageEquipAllDto) => o.assetId !== null)
  @IsInt()
  @Min(0)
  assetId: number | null;
}

/**
 * `PUT /inventory/user/decal`: one zone of one car (Decal System #1–8).
 * `decalAssetId` null clears the zone. x / y = 0.0–1.0 inside the zone
 * (0.5 / 0.5 = its default centre), scale 0.5×–1.5×.
 */
export class GarageDecalDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  carSkinAssetId?: number;

  @IsIn(DECAL_ZONES)
  zone: DecalZone;

  /** The decal to place; `null` clears the zone (DEC-001 is asset id 0). */
  @ValidateIf((o: GarageDecalDto) => o.decalAssetId !== null)
  @IsInt()
  @Min(0)
  decalAssetId: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  x?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  y?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.5)
  @Max(1.5)
  scale?: number;

  /** Legacy painter rotation (degrees); kept from the zone when omitted. */
  @IsOptional()
  @IsNumber()
  angle?: number;

  /**
   * Decal System #16 Flip: mirrored left ↔ right in place. Omitted = kept from
   * the zone when the same design is saved again, else not flipped.
   */
  @IsOptional()
  @IsBoolean()
  flipped?: boolean;
}

/**
 * `PUT /inventory/user/stickers`: the in-match sticker loadout in slot order
 * (INV-04: add / remove / reorder). At most 5; a 6th is refused.
 */
export class GarageStickersDto {
  @IsArray()
  @ArrayMaxSize(16)
  @Type(() => String)
  @IsString({ each: true })
  @Matches(/^STK-[A-Z0-9]{2,6}$/, { each: true })
  slots: string[];
}

/** `POST /inventory/user/restore-kit`: Restore factory kit (Car Instance #8). */
export class GarageRestoreKitDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  carSkinAssetId?: number;
}
