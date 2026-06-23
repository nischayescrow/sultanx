import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { GameDataTrxnType } from '../schemas/game-data-transaction.schema';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import {
  CurrencyType,
  GameDataSource,
} from '@/modules/gameData/schemas/gameData.schema';
import {
  AssetRarity,
  AssetType,
} from '@/modules/assetData/schemas/assetData.schema';

export class CreateGameDataTrxnDto {
  @IsNotEmpty()
  @IsString()
  userId?: string;

  @IsNotEmpty()
  @IsEnum(GameDataSource)
  source: GameDataSource;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  assetName: CreateLocalizedTextDto;

  @IsNotEmpty()
  @IsEnum(AssetType)
  assetType: AssetType;

  @IsOptional()
  @IsEnum(CurrencyType)
  currencyType?: CurrencyType;

  @IsNotEmpty()
  @IsNumber()
  assetId: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  assetDescription?: CreateLocalizedTextDto;

  @IsOptional()
  @IsEnum(AssetRarity)
  rarity?: AssetRarity;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  quantity: number;

  @IsOptional()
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
