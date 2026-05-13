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

export class CreateAchmtProgressDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsString()
  achievement_id: string;

  @IsOptional()
  @IsNumber()
  progress?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  completedAt?: Date | null;
}

export class UpdateAchmtProgressDto extends PartialType(
  CreateAchmtProgressDto,
) {}
