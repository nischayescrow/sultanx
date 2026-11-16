import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { GameDataTrxnType } from '../schemas/game-data-transaction.schema';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import { GameDataSource } from '@/modules/gameData/schemas/gameData.schema';
import {
  AssetRarity,
  AssetType,
  CurrencyType,
} from '@/modules/assetData/schemas/assetData.schema';

export class CreateGameDataTrxnDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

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

  /** Pre-allocated id so level-progress can reference the trxn before the worker inserts it. */
  @IsOptional()
  @IsMongoId()
  _id?: string;
}

export type GameDataTrxnCreatePayload = CreateGameDataTrxnDto & {
  _id?: string;
  /**
   * Inventory ownership source (M15): level_up, rank_item, daily, mission …
   * Defaults from `source` (store / reward / default). Not stored on the ledger.
   */
  grantSource?: string;
};
