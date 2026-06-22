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
import {
  RewardCurrType,
  RewardType,
} from '@/modules/gameData/schemas/gameData.schema';
import { ItemRarity, ItemType } from '@/modules/assetData/schemas/item.schema';
import { RewardReason } from '../schemas/reward-transaction.schema';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';

export class CreateRewardTrxnDto {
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
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  reward_name: CreateLocalizedTextDto;

  @IsNotEmpty()
  @IsEnum(RewardType)
  reward_type: number;

  @IsNotEmpty()
  @IsEnum(RewardReason)
  reward_reason: string;

  @IsOptional()
  @IsEnum(ItemType)
  item_type?: ItemType;

  @IsOptional()
  @IsEnum(RewardCurrType)
  currency_type?: RewardCurrType;

  @IsNotEmpty()
  @IsNumber()
  image_no: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  reward_description?: CreateLocalizedTextDto;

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

export class UpdateRewardTrxnDto extends PartialType(CreateRewardTrxnDto) {}
