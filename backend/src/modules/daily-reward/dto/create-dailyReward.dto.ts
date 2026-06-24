import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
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
import { Types } from 'mongoose';

export class BumperRewardDto {
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => LocalizedText)
  bmpTitleText: LocalizedText;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => LocalizedText)
  bmpAmtText: LocalizedText;

  @IsNotEmpty()
  @IsArray()
  @ArrayMinSize(1)
  bumperRewardIds?: Types.ObjectId[];
}

export class RewardDayDto {
  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  date: Date;

  @IsOptional()
  @ValidateNested()
  @Type(() => BumperRewardDto)
  bumperReward?: BumperRewardDto;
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
