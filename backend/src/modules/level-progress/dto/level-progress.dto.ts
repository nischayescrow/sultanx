import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';

export class CreateLevelProgressDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsNumber()
  prev_level: number;

  @IsNotEmpty()
  @IsNumber()
  current_level: number;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  changed_at: Date;

  @IsNotEmpty()
  @IsString()
  reward_trnx_id: string;
}

export class UpdateLevelProgressDto extends PartialType(
  CreateLevelProgressDto,
) {}
