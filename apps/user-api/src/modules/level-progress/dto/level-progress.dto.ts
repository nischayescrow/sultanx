import {
  IsBoolean,
  IsDate,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';

export class CreateLevelProgressDto {
  @IsNotEmpty()
  @IsMongoId()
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

  @IsOptional()
  @IsMongoId()
  gameDataTrnxId?: string | null;

  @IsOptional()
  @IsMongoId()
  rewardGrantId?: string | null;

  @IsOptional()
  @IsString()
  itemCode?: string | null;

  @IsOptional()
  @IsNumber()
  rcGranted?: number | null;

  @IsOptional()
  @IsBoolean()
  acked?: boolean;
}

export class UpdateLevelProgressDto extends PartialType(
  CreateLevelProgressDto,
) {}
