import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateRewardHistoryDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  @Max(7)
  day: number;

  @IsNotEmpty()
  @IsString()
  reward_type: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  amount: number;

  @IsOptional()
  @IsBoolean()
  isSpecial?: boolean;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  claimedAt: Date;
}

export class UpdateRewardHistoryDto extends PartialType(
  CreateRewardHistoryDto,
) {}
