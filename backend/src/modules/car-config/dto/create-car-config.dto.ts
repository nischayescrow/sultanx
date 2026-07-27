import { PlayerAssetDto } from '@/modules/player-inventory/dto/create-player-inventory.dto';
import { PartialType, PickType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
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
  eqpDecals?: number[];

  @IsOptional()
  eqpRims?: number;

  @IsOptional()
  eqpCarSkins?: number;
}

export class UpdateCarConfigDto extends PartialType(CreateCarConfigDto) {}

export class UpdateUserCarConfigDto extends PickType(CreateCarConfigDto, [
  'eqpRims',
  'eqpDecals',
  'eqpCarSkins',
] as const) {}
