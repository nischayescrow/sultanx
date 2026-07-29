import { PartialType, PickType } from '@nestjs/mapped-types';
import {
  IsArray,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
} from 'class-validator';

export class CreateCarConfigDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  assetId: number;

  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  @Min(0, { each: true })
  eqpDecals?: number[];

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
  eqpPlateDeco?: number;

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

export class UpdateCarConfigDto extends PartialType(CreateCarConfigDto) {}

export class UpdateUserCarConfigDto extends PickType(CreateCarConfigDto, [
  'eqpDecals',
  'eqpRims',
  'eqpCarSkins',
  'eqpExhaustFx',
  'eqpUnderglow',
  'eqpPlateDeco',
  'eqpPlateNumber',
  'eqpDriftTail',
  'eqpEngineSound',
  'eqpHornSound',
] as const) {}
