import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  Min,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import { Type } from 'class-transformer';
import { AchievementTaskKey } from '../types/achievement.type';

export class CreateAchmTierDocDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  tier: number;

  @IsNotEmpty()
  @IsNumber()
  @IsPositive()
  requiredAmount: number;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  requiredTask: CreateLocalizedTextDto;

  @IsNotEmpty()
  @IsMongoId()
  rewardId: string;
}

export class CreateAchmDocDto {
  @IsNotEmpty()
  @IsEnum(AchievementTaskKey)
  taskKey: AchievementTaskKey;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  name: CreateLocalizedTextDto;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  requiredTask: CreateLocalizedTextDto;

  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateAchmTierDocDto)
  tiers: CreateAchmTierDocDto[];
}

export class UpdateAchmDocDto extends PartialType(CreateAchmDocDto) {}
