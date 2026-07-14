import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import { Type } from 'class-transformer';
import { AchievementStatus } from '../schemas/achievement.schema';

export class CreateAchmDocDto {
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  name: CreateLocalizedTextDto;

  @IsOptional()
  @IsMongoId()
  gameMode?: string | null;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  requiredTask: CreateLocalizedTextDto;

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

export class UpdateAchmDocDto extends PartialType(CreateAchmDocDto) {}
