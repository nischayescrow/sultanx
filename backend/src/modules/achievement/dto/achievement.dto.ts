import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';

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
  reward_id: string;
}

export class UpdateAchievementDto extends PartialType(CreateAchievementDto) {}
