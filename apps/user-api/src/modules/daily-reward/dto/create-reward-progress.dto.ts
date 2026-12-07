import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Max,
  Min,
} from 'class-validator';

export class CreateRewardProgressDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(127)
  claimStateMask?: number;

  @IsOptional()
  @IsBoolean()
  bumperRewardClaimed?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(7)
  currentDay?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  lastClaimedAt?: Date;
}

export class UpdateRewardProgressDto extends PartialType(
  CreateRewardProgressDto,
) {}
