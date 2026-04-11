import { PartialType } from '@nestjs/mapped-types';
import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateDailyRewardDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  @Max(7)
  day: number;

  @IsNotEmpty()
  @IsString()
  reward_type: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  amount: number;

  @IsOptional()
  @IsBoolean()
  isSpecial?: boolean;
}

export class UpdateDailyRewardDto extends PartialType(CreateDailyRewardDto) {}
