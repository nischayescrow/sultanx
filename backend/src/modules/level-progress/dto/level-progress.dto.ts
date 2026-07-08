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
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  prevLevel: number;

  @IsNotEmpty()
  @IsNumber()
  currentLevel: number;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  changedAt: Date;

  @IsNotEmpty()
  @IsString()
  gameDataTrnxId: string;
}

export class UpdateLevelProgressDto extends PartialType(
  CreateLevelProgressDto,
) {}
