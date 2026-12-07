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
import { PartialType } from '@nestjs/mapped-types';
import { DecalLocation } from '@/modules/car-config/schemas/car-config.schema';
import { CarStatus } from '../schemas/car.schema';

export class DefaultDecalGeometryDto {
  @IsEnum(DecalLocation)
  location: DecalLocation;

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
  @Type(() => DefaultDecalGeometryDto)
  defaultDecalGeometry?: DefaultDecalGeometryDto[];
}

export class UpdateCarDto extends PartialType(CreateCarDto) {}
