import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import {
  AssetRarity,
  AssetType,
  CurrencyType,
} from '../../asset-data/schemas/assetData.schema';
import { GameDataSource } from '../../game-data/schemas/gameData.schema';
import { GameDataTrxnType } from '../schemas/game-data-transaction.schema';

export class CreateGameDataTrxnDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @Type(() => Number)
  @IsEnum(GameDataSource)
  source: GameDataSource;

  @IsNotEmpty()
  @IsString()
  assetName: string;

  @IsNotEmpty()
  @IsEnum(AssetType)
  assetType: AssetType;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(CurrencyType)
  currencyType?: CurrencyType;

  @IsNotEmpty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  assetId: number;

  @IsOptional()
  @IsString()
  assetDescription?: string;

  @IsOptional()
  @IsEnum(AssetRarity)
  rarity?: AssetRarity;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  quantity: number;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(GameDataTrxnType)
  transactionType?: GameDataTrxnType;

  @IsOptional()
  @IsBoolean()
  isConsumable?: boolean;

  @IsOptional()
  @IsBoolean()
  isTradable?: boolean;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  expiresAt?: Date;
}

export class UpdateGameDataTrxnDto extends PartialType(CreateGameDataTrxnDto) {}
