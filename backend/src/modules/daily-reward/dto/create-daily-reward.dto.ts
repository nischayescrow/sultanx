import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsArray,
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
import { RewardTypes } from '../schemas/daily-reward.schema';

export class RewardDayDto {
  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  date: number;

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
}

export class CreateDailyRewardDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  startDate: number;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  endDate: number;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RewardDayDto)
  rewards: RewardDayDto[];
}

export class UpdateDailyRewardDto extends PartialType(CreateDailyRewardDto) {}
