import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Types } from 'mongoose';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import { Type } from 'class-transformer';

export class CreateAchievementDto {
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  name: CreateLocalizedTextDto;

  @IsOptional()
  @IsString()
  game_mode?: string;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  requiredTask: CreateLocalizedTextDto;

  @IsNotEmpty()
  @IsNumber()
  requiredAmount: number;

  @IsNotEmpty()
  @IsString()
  reward_id: Types.ObjectId;
}

export class UpdateAchievementDto extends PartialType(CreateAchievementDto) {}
