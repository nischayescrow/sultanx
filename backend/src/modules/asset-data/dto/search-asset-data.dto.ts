import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { AssetRarity, AssetType } from '../schemas/assetData.schema';

export class SearchAssetDataQueryDto {
  @IsOptional()
  @IsString()
  @MinLength(1, {
    message: 'Search text must have at least 1 character length!',
  })
  text?: string;

  @IsOptional()
  @IsEnum(AssetType)
  assetType?: AssetType;

  @IsOptional()
  @IsEnum(AssetRarity)
  rarity?: AssetRarity;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) =>
    value === undefined || value === '' ? undefined : value === 'true',
  )
  isActive?: boolean;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  page: number = 0;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  limit: number = 10;
}
