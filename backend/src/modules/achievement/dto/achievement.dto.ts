import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { AchievementStatus } from '../schemas/achievement.schema';
import { RequiredTask } from '../types/required-task.type';

export class CreateAchievementDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsOptional()
  @IsMongoId()
  gameMode?: string | null;

  @IsNotEmpty()
  @IsEnum(RequiredTask)
  requiredTask: RequiredTask;

  @IsNotEmpty()
  @IsNumber()
  @IsPositive()
  requiredAmount: number;

  @IsNotEmpty()
  @IsMongoId()
  rewardId: string;

  @IsOptional()
  @IsEnum(AchievementStatus)
  status?: AchievementStatus;
}

export class UpdateAchievementDto extends PartialType(CreateAchievementDto) {}
