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
  ValidateNested,
} from 'class-validator';

export class UserClaimStateDto {
  @IsOptional()
  @IsBoolean()
  day1?: boolean;

  @IsOptional()
  @IsBoolean()
  day2?: boolean;

  @IsOptional()
  @IsBoolean()
  day3?: boolean;

  @IsOptional()
  @IsBoolean()
  day4?: boolean;

  @IsOptional()
  @IsBoolean()
  day5?: boolean;

  @IsOptional()
  @IsBoolean()
  day6?: boolean;

  @IsOptional()
  @IsBoolean()
  day7?: boolean;

  @IsOptional()
  @IsBoolean()
  bumper_reward_claimed?: boolean;
}

export class CreateRewardProgressDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsOptional()
  @IsString()
  cycle_id?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => UserClaimStateDto)
  claimState?: UserClaimStateDto;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(7)
  currentDay?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  lastClaimedAt?: Date;

  @IsOptional()
  @IsNumber()
  streak?: number;

  @IsOptional()
  @IsBoolean()
  claimedToday?: boolean;
}

export class UpdateRewardProgressDto extends PartialType(
  CreateRewardProgressDto,
) {}
