import {
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';

export class CreateLeaderboardDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  @IsOptional()
  @IsNumber()
  dailyRankXp?: number;

  @IsOptional()
  @IsNumber()
  weeklyRankXp?: number;

  @IsOptional()
  @IsNumber()
  seasonRankXp?: number;
}

export class UpdateLeaderboardDto extends PartialType(CreateLeaderboardDto) {}
