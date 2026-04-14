import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateRewardProgressDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsString()
  cycle_id: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  @Max(7)
  currentDay: number;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  lastClaimedAt: Date;

  @IsNotEmpty()
  @IsNumber()
  streak: number;

  @IsNotEmpty()
  @IsBoolean()
  claimedToday: boolean;
}

export class UpdateRewardProgressDto extends PartialType(
  CreateRewardProgressDto,
) {}
