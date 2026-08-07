import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AssetRarity,
  AssetType,
  CurrencyType,
} from '../schemas/assetData.schema';

export class AssetMetaDataDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  parentAssetId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  defaultSkinAssetId?: number;
}

export class CreateAssetDataDto {
  @IsString()
  @IsNotEmpty()
  assetName: string;

  @IsEnum(AssetType)
  assetType: AssetType;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(CurrencyType)
  currencyType?: CurrencyType;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  assetId: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(AssetRarity)
  rarity?: AssetRarity;

  @IsOptional()
  @ValidateNested()
  @Type(() => AssetMetaDataDto)
  metaData?: AssetMetaDataDto;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateAssetDataDto extends PartialType(CreateAssetDataDto) {}
