import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import {
  RewardCurrency,
  RewardCurrType,
  RewardType,
} from '../schemas/reward.schema';
import { Type } from 'class-transformer';

export class RewardCurrencyDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsEnum(RewardCurrType)
  type: RewardCurrType;
}

export class CreateRewardDto {
  @IsNotEmpty()
  @IsEnum(RewardType)
  reward_type: number;

  @IsOptional()
  @IsString()
  item_id?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => RewardCurrencyDto)
  currency?: RewardCurrencyDto;

  @IsNotEmpty()
  @IsNumber()
  quantity: number;

  @IsNotEmpty()
  @IsNumber()
  image_no: number;

  @IsOptional()
  @IsBoolean()
  isConsumable?: boolean;

  @IsOptional()
  @IsBoolean()
  isTradable?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  expiresAt?: Date;
}

export class UpdateRewardDto extends PartialType(CreateRewardDto) {}
