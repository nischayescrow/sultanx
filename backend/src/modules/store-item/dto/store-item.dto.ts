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
import { RewardType } from '@/modules/gameData/schemas/gameData.schema';

export class CreateRewardDto {
  @IsNotEmpty()
  @IsEnum(RewardType)
  reward_type: number;

  @IsNotEmpty()
  @IsString()
  item_id: string;

  @IsNotEmpty()
  @IsNumber()
  quantity: number;

  @IsNotEmpty()
  @IsNumber()
  image_no: number;

  @IsOptional()
  @IsBoolean()
  isConsumable?: boolean;

  @IsOptional()
  @IsBoolean()
  isTradable?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  expiresAt?: Date;
}

export class UpdateRewardDto extends PartialType(CreateRewardDto) {}
