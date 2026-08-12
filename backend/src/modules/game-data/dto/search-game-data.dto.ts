import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  AssetRarity,
  AssetType,
} from '@/modules/asset-data/schemas/assetData.schema';
import { GameDataSource } from '../schemas/gameData.schema';

export class SearchGameDataQueryDto {
  @IsOptional()
  @IsString()
  @MinLength(1, {
    message: 'Search text must have at least 1 character length!',
  })
  text?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsEnum(GameDataSource)
  source?: GameDataSource;

  @IsOptional()
  @IsEnum(AssetType)
  assetType?: AssetType;

  @IsOptional()
  @IsEnum(AssetRarity)
  assetRarity?: AssetRarity;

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
