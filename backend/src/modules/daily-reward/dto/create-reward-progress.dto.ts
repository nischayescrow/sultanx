import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateRewardProgressDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsOptional()
  @IsString()
  cycle_id?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(7)
  currentDay?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  lastClaimedAt?: Date;

  @IsOptional()
  @IsNumber()
  streak?: number;

  @IsOptional()
  @IsBoolean()
  claimedToday?: boolean;
}

export class UpdateRewardProgressDto extends PartialType(
  CreateRewardProgressDto,
) {}
