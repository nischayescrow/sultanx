import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

export class BumperRewardDto {
  @IsNotEmpty()
  @IsString()
  bmpTitleText: string;

  @IsNotEmpty()
  @IsString()
  bmpAmtText: string;

  @IsNotEmpty()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  bumperRewardIds: string[];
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
  rewardIds: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => BumperRewardDto)
  bumperReward?: BumperRewardDto;

  @IsNotEmpty()
  @IsString()
  rewardTitleText: string;

  @IsNotEmpty()
  @IsString()
  rewardAmtText: string;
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
