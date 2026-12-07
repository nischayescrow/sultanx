import { PartialType } from '@nestjs/mapped-types';
import {
  IsBoolean,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
} from 'class-validator';

export class CreateStoreDto {
  @IsNotEmpty()
  @IsMongoId()
  gameDataId: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rcPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  rgPrice?: number;

  @IsOptional()
  @IsBoolean()
  isFree?: boolean;

  @IsOptional()
  @IsBoolean()
  isLimited?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountPercent?: number;

  @IsOptional()
  @IsNumber()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateStoreDto extends PartialType(CreateStoreDto) {}
