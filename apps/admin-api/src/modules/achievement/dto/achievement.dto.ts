import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { AchievementTaskKey } from '../types/achievement.type';

export class CreateAchievementTierDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  tier: number;

  @IsNotEmpty()
  @IsNumber()
  @IsPositive()
  requiredAmount: number;

  @IsNotEmpty()
  @IsString()
  requiredTask: string;

  @IsNotEmpty()
  @IsMongoId()
  rewardId: string;
}

export class CreateAchievementDto {
  @IsNotEmpty()
  @IsEnum(AchievementTaskKey)
  taskKey: AchievementTaskKey;

  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsString()
  requiredTask: string;

  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateAchievementTierDto)
  tiers: CreateAchievementTierDto[];
}

export class UpdateAchievementDto extends PartialType(CreateAchievementDto) {}
