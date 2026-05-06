import { IsNotEmpty, IsNumber, IsString } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';

export class CreateAchievementDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsString()
  game_mode: string;

  @IsNotEmpty()
  @IsString()
  requiredTask: string;

  @IsNotEmpty()
  @IsNumber()
  requiredAmount: number;
}

export class UpdateAchievementDto extends PartialType(CreateAchievementDto) {}
