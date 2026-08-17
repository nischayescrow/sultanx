import { PartialType, PickType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
// import { DecalLocation } from '../schema/car-config.schema';

// export class EquippedDecalDto {
//   @IsNotEmpty()
//   @IsNumber()
//   @Min(0)
//   decalAssetId: number;

//   @IsNotEmpty()
//   @IsEnum(DecalLocation)
//   location: DecalLocation;

//   @IsNotEmpty()
//   @IsNumber()
//   radius: number;

//   @IsNotEmpty()
//   @IsNumber()
//   angle: number;
// }

export class EquippedDecalDto {
  @IsNumber()
  @Min(0)
  decalAssetId: number;

  @IsNumber()
  @Min(0)
  location: number;

  @IsNumber()
  @Min(0)
  radius: number;

  @IsNumber()
  angle: number;
}

export class CarThemeLoadoutDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EquippedDecalDto)
  eqpDecals?: EquippedDecalDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpRims?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpExhaustFx?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpUnderglow?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpPlateNumber?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpDriftTail?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpEngineSound?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpHornSound?: number;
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
  @Min(0)
  eqpRims?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpCarSkins?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpExhaustFx?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpUnderglow?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpPlateNumber?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpDriftTail?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpEngineSound?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpHornSound?: number;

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
] as const) {}
