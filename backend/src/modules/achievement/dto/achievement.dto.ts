import { IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Types } from 'mongoose';

export class CreateAchievementDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  game_mode?: string;

  @IsNotEmpty()
  @IsString()
  requiredTask: string;

  @IsNotEmpty()
  @IsNumber()
  requiredAmount: number;

  @IsNotEmpty()
  @IsString()
  reward_id: Types.ObjectId;
}

export class UpdateAchievementDto extends PartialType(CreateAchievementDto) {}
