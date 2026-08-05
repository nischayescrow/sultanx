import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import {
  ChallengeMetric,
  ChallengeStatus,
} from '../schemas/challenge.schema';

export class CreateChallengeDto {
  @IsNotEmpty()
  @IsString()
  @Matches(/^[A-Za-z0-9_]+$/, {
    message: 'code may only contain letters, numbers, and underscores',
  })
  code: string;

  @IsNotEmpty()
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  @IsOptional()
  @IsEnum(ChallengeStatus)
  status?: ChallengeStatus;

  @IsNotEmpty()
  @IsEnum(ChallengeMetric)
  metric: ChallengeMetric;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  iconId: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  winExp: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  lossExp: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  drawExp: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxXpPerMatch: number;

  @IsOptional()
  @IsObject()
  metaData?: Record<string, any>;
}

export class UpdateChallengeDto extends PartialType(CreateChallengeDto) {}
