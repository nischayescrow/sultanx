import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { RewardTypes } from '../schemas/daily-reward.schema';

export class CreateRewardHistoryDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsString()
  cycle_id: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  date: Date;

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

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  claimedAt: Date;
}

export class UpdateRewardHistoryDto extends PartialType(
  CreateRewardHistoryDto,
) {}
