import { PartialType, PickType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { DecalLocation } from '../schema/car-config.schema';

export class EquippedDecalDto {
  @IsNumber()
  @Min(0)
  decalAssetId: number;

  @IsEnum(DecalLocation)
  location: DecalLocation;

  @IsNumber()
  radius: number;

  @IsNumber()
  angle: number;

  /** Position in the zone, 0.0–1.0 of its bounds (Decal System #11; M16). */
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

  /** 0.5×–1.5× of the design's default size (Decal System #5; M16). */
  @IsOptional()
  @IsNumber()
  @Min(0.5)
  @Max(1.5)
  scale?: number;

  /** Mirrored left ↔ right (Decal System #16 Flip; M16). Omitted = the zone keeps its stored flip. */
  @IsOptional()
  @IsBoolean()
  flipped?: boolean;
}

/** Per-car slots: `null` or -1 empties a slot; asset id 0 is a real item (BF9). */
export class CarThemeLoadoutDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EquippedDecalDto)
  eqpDecals?: EquippedDecalDto[];

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpRims?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpExhaustFx?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpUnderglow?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpPlateNumber?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpDriftTail?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpEngineSound?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpHornSound?: number | null;

  /** Number Plate Decoration (PDC-###; M16). */
  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpPlateDecoration?: number | null;
}

export class CreateCarConfigDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  carAssetId: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  skinAssetId?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EquippedDecalDto)
  eqpDecals?: EquippedDecalDto[];

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpRims?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpCarSkins?: number;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpExhaustFx?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpUnderglow?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpPlateNumber?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpDriftTail?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpEngineSound?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpHornSound?: number | null;

  /** Number Plate Decoration (PDC-###; M16). */
  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpPlateDecoration?: number | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => CarThemeLoadoutDto)
  defaultConfig?: CarThemeLoadoutDto;
}

export class UpdateCarConfigDto extends PartialType(CreateCarConfigDto) {}

export class UpdateUserCarConfigDto extends PickType(CreateCarConfigDto, [
  'eqpDecals',
  'eqpRims',
  'eqpCarSkins',
  'eqpExhaustFx',
  'eqpUnderglow',
  'eqpPlateNumber',
  'eqpDriftTail',
  'eqpEngineSound',
  'eqpHornSound',
  'eqpPlateDecoration',
] as const) {}
