import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CarStatus } from '../schemas/car.schema';
import { PartialType } from '@nestjs/mapped-types';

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

export class CreateCarDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsNumber()
  assetId: number;

  @IsOptional()
  @IsEnum(CarStatus)
  status?: CarStatus;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EquippedDecalDto)
  defaultDecalPlacement?: EquippedDecalDto[];
}

export class UpdateCarDto extends PartialType(CreateCarDto) {}
