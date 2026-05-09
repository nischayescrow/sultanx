import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { RewardCurrType, RewardType } from '../schemas/reward.schema';
import { Type } from 'class-transformer';

export class CurrenyRewardDto {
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
  @Type(() => CurrenyRewardDto)
  currency?: CurrenyRewardDto;

  @IsNotEmpty()
  @IsNumber()
  quantity: number;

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
