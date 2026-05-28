import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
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

export class BumperRewardDto {
  @IsNotEmpty()
  @IsString()
  bmp_title_text: string;

  @IsNotEmpty()
  @IsString()
  bmp_amt_text: string;

  @IsNotEmpty()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  bumper_reward_ids?: string[];
}

export class RewardDayDto {
  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  date: Date;

  @IsNotEmpty()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  reward_ids: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => BumperRewardDto)
  bumper_reward?: BumperRewardDto;

  @IsNotEmpty()
  @IsString()
  reward_title_text: string;

  @IsNotEmpty()
  @IsString()
  reward_amt_text: string;
}

export class CreateDailyRewardDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  startDate: Date;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  endDate: Date;

  @IsNotEmpty()
  @IsString()
  displayName: string;

  @IsArray()
  @ArrayMinSize(7)
  @ValidateNested({ each: true })
  @Type(() => RewardDayDto)
  rewards: RewardDayDto[];
}

export class UpdateDailyRewardDto extends PartialType(CreateDailyRewardDto) {}
