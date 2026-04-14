import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { RewardTypes } from '../schemas/daily-reward.schema';

export class RewardDayDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  @Max(7)
  day: number;

  @IsNotEmpty()
  @IsEnum(RewardTypes)
  reward_type: RewardTypes;

  @IsOptional()
  @IsString()
  item_id?: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  amount: number;

  @IsOptional()
  @IsBoolean()
  isSpecial?: boolean;
}

export class CreateDailyRewardDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsNotEmpty()
  @IsString()
  version: string;

  @IsArray()
  @ArrayMaxSize(7)
  @ArrayMinSize(7)
  @ValidateNested({ each: true })
  @Type(() => RewardDayDto)
  rewards: RewardDayDto[];
}

export class UpdateDailyRewardDto extends PartialType(CreateDailyRewardDto) {}
