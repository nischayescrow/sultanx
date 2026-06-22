import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  RewardCurrType,
  RewardType,
} from '@/modules/gameData/schemas/gameData.schema';
import { ItemRarity, ItemType } from '@/modules/assetData/schemas/item.schema';
import { TrxnReason } from '../schemas/inventory-transaction.schema';

export class CreateInventoryTrxnDto {
  @IsOptional()
  @IsString()
  user_id?: string;

  @IsOptional()
  @IsString()
  cycle_id?: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  reward_date: Date;

  @IsNotEmpty()
  @IsString()
  reward_name: string;

  @IsNotEmpty()
  @IsEnum(RewardType)
  reward_type: number;

  @IsNotEmpty()
  @IsEnum(TrxnReason)
  reward_reason: TrxnReason;

  @IsOptional()
  @IsEnum(ItemType)
  item_type?: string;

  @IsOptional()
  @IsEnum(RewardCurrType)
  currency_type?: RewardCurrType;

  @IsNotEmpty()
  @IsNumber()
  image_no: number;

  @IsOptional()
  @IsString()
  reward_description?: string;

  @IsOptional()
  @IsEnum(ItemRarity)
  item_rarity?: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  quantity: number;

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

export class UpdateInventoryTrxnDto extends PartialType(
  CreateInventoryTrxnDto,
) {}
